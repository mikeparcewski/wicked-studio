"""Verify the installed Studio Voice UI. Requires Python 3.10+, Playwright and Chromium."""
import argparse
import hashlib
import json
import os
import runpy
import tempfile
from contextlib import contextmanager
from datetime import datetime, timezone
from html.parser import HTMLParser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from urllib.parse import urlsplit

# SHA-256 over sorted compact JSON mapping every path under dist to its SHA-256.
DISTRIBUTIONS = {
    '0.24.3': '156bbd43b672a82e866fe17f9390088b7e52c065db291b03f4d9a6e5ebe21838',
    '0.24.4': 'bb2b3163c70d45672d0c0380747411753486074ba6f14392d08e91cbadced15f',
}

def need(ok,why):
    if not ok: raise AssertionError(why)
def read(path): return json.loads(path.read_bytes())
def sha(blob): return hashlib.sha256(blob).hexdigest()
def now(): return datetime.now(timezone.utc).isoformat(timespec='seconds')

def package(path,ver):
    meta=read(path/'package.json')
    need(meta['name']=='wicked-studio' and meta['version']==ver,'Name or version mismatch')
    dist=path/'dist'
    need(dist.is_dir() and not dist.is_symlink(),'No plain dist folder')
    entries={}
    for file in sorted(dist.rglob('*')):
        need(not file.is_symlink(),'Link in dist')
        if file.is_file():entries[file.relative_to(dist).as_posix()]=sha(file.read_bytes())
    need('index.html' in entries and len(entries)>10,'Incomplete dist')
    inv=read(dist/'testid-inventory.json')
    need(inv['studioVersion']==ver,'Wrong selector inventory version')
    class Assets(HTMLParser):
        def handle_starttag(self,tag,attrs):
            a=dict(attrs)
            if tag=='script' and a.get('src'):initial.append(a['src'])
            if tag=='link' and a.get('rel') in ('modulepreload','stylesheet'):initial.append(a['href'])
    initial=[]
    Assets().feed((dist/'index.html').read_text())
    need(any(i.endswith('.js') for i in initial),'Missing entry point')
    need(all(not urlsplit(i).netloc and not urlsplit(i).scheme and i.removeprefix('./').lstrip('/') in entries for i in initial),'External or missing asset')
    return dist,entries,{'version':ver,'dist_files':len(entries),'index_sha256':entries['index.html'],
        'entry_points':initial,'dist_listing_sha256':sha(json.dumps(entries,sort_keys=True,separators=(',',':')).encode())}


@contextmanager
def host(dist,listing,out):
    import mimetypes
    class Host(BaseHTTPRequestHandler):
        def log_message(self,*args): pass
        def do_GET(self):
            if self.headers.get('Host','')!=self.server.expected_host:
                self.send_error(403)
                return
            key=urlsplit(self.path).path.removeprefix('/') or 'index.html'
            if key not in listing:
                self.send_error(404)
                return
            file=dist/key
            blob=file.read_bytes()
            if sha(blob)!=listing[key]:
                self.send_error(409)
                return
            self.send_response(200)
            self.send_header('Content-Type',mimetypes.guess_type(key)[0] or 'application/octet-stream')
            self.send_header('Cache-Control','no-store')
            self.send_header('Content-Length',str(len(blob)))
            self.end_headers()
            try:self.wfile.write(blob)
            except (BrokenPipeError,ConnectionResetError):pass
            served.add(key)
    served=set()
    with ThreadingHTTPServer(('127.0.0.1',0),Host) as server:
        port=server.server_port
        need(port>1024,'Unexpected loopback port')
        server.expected_host='127.0.0.1:'+str(port)
        out['port']=port
        t=Thread(target=server.serve_forever,daemon=True)
        t.start()
        try:
            yield 'http://'+server.expected_host
        finally:
            server.shutdown()
            t.join(timeout=3)
            out['served_verified_files']=len(served)
            out['entry_served']=sorted(i for i in served if i=='index.html' or (i.endswith('.js') and 'index-' in i))
    need('index.html' in served and any(i.endswith('.js') for i in served),'No actual UI was served')


def summarize(out, expected):
    rows = out['results']
    control = out['expect'] == '0.24.3'
    need(len(expected) == (2 if control else 16) and len(set(expected)) == len(expected),
         'Incomplete test definition')
    need([row['name'] for row in rows] == expected, 'Incomplete browser matrix')
    need(all(row['ok'] for row in rows), 'Browser check failed. See results.')
    need(not out['unexpected_writes'] and not any(row['errors'] for row in rows), 'Unexpected activity')
    if control:
        need(out['actions'] == 2 and all(row.get('unexpected_approval_reproduced') is True for row in rows),
             'Both controls must reproduce the unwanted approval')
        return 'REPRODUCED'
    need(out['actions'] == 3 and not any(row.get('unexpected_approval_reproduced') for row in rows),
         'Wrong candidate actions')
    return 'PASS'


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--package-dir', type=Path, required=True)
    parser.add_argument('--expect', choices=tuple(DISTRIBUTIONS), required=True)
    parser.add_argument('--out', type=Path, required=True)
    args = parser.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)
    report = args.out / 'result.json'
    if report.exists() or report.is_symlink():
        parser.error('Choose an output directory without an existing result.json')
    script = Path(__file__).with_name('voice-browser.py')
    api = runpy.run_path(str(script))
    control = args.expect == '0.24.3'
    expected = api['cases']()['control' if control else 'installed']
    out = dict(started=now(), expect=args.expect, verdict='FAILED', results=[],
               test_sha256=sha(Path(__file__).read_bytes()), fixture_sha256=sha(script.read_bytes()),
               scope='Installed browser UI with simulated jobs and speech. No live services.')
    try:
        dist, listing, spec = package(args.package_dir.resolve(strict=True), args.expect)
        out.update(spec)
        need(spec['dist_listing_sha256'] == DISTRIBUTIONS[args.expect], 'Wrong installed distribution')
        out['fixture_checks'] = api['selftest'](dist)
        with tempfile.TemporaryDirectory(prefix='voice-check-') as folder:
            top = Path(folder).resolve(strict=True)
            env = {'PATH': os.environ['PATH'], 'HOME': str(top), 'TMPDIR': str(top),
                   'LANG': 'C.UTF-8', 'CI': 'true', 'NO_PROXY': '127.0.0.1,localhost'}
            with host(dist, listing, out) as origin:
                api['exercise'](origin, control, env, top, out)
        rows = out['results']
        out['valid_audio_inputs'] = sum(len(row['speech']) for row in rows)
        out['actions'] = sum(len(row['actions']) for row in rows)
        out['typed_turns'] = sum(item[1] == 'typed' for row in rows for item in row['controls'])
        out['unexpected_writes'] = sum(len(row['unexpected']) for row in rows)
        out['verdict'] = summarize(out, expected)
    except Exception as exc:
        out['error'] = api['describe'](exc)
    finally:
        out['finished'] = now()
        out['passed_cases'] = sum(bool(r.get('ok')) for r in out['results'])
        out['expected_cases'] = len(expected)
        with report.open('x', encoding='utf-8') as f:
            json.dump(out, f, ensure_ascii=False, indent=2)
            f.write('\n')
        print(args.expect, out['verdict'], out['passed_cases'], 'of', len(expected), out.get('error', ''), flush=True)
    return int(out['verdict'] != ('REPRODUCED' if control else 'PASS'))


if __name__ == '__main__':
    raise SystemExit(main())
