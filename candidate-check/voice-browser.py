"""Synthetic Studio API and installed-browser Voice checks. No real jobs or external origins."""
import io, json, math, re, struct, time, wave
from collections import Counter
from urllib.parse import urlsplit
from datetime import datetime, timezone

A,B,C='r-dark','r-hook','r-form'
TITLES={A:'Dark mode for settings',B:'Retry failed webhook sends',C:'Design an invoice form'}
SEND='send it back with a note add tests'
MIXED=['yes, but not yet','go ahead if the tests pass',SEND,'okay, reject it']
GONE=[SEND,'reject it','Send it, back']
MOVED=['okay, reject the dark mode job',SEND,'yes, reject it']
CONFIRM=['confirm','confirmed','yes','yeah','yep','correct',"that's right",'do it','send it','send','go ahead','ok','okay']
ACCEPT=['That’s right.','yes please','yeah, go ahead','okay do it','yes, send it please','ok, confirm','do it now','yes thank you','Yes. Confirm.','yes,please','send now','okay, send']
CAUTION=['send it back with a note add tests','ok send it back','yes, but not yet','go ahead if ready','confirm?','yes 不',
         'yes no','okay wait','do it later','yes to the other job','send it to the other job','go ahead and stop','yes please send it back',
         'please','now','thanks','yes, , confirm','okay not now','yes approve it','send thanks','send thank you','send yes','send thanks now','yes, send thanks']
def cases():
    return {'control':['prefix-yes','prefix-send'],
      'installed':['mixed-and-revise','plain-approval','replace-rejection','undo','steer','stop',
        'closed-0','closed-1','closed-2','moved-0','moved-1','moved-2','after-refresh','three-jobs',
        'hold-long-replies','complete-replies']}
def need(ok,message):
    if not ok: raise AssertionError(message)
def clock():return datetime.now(timezone.utc).isoformat(timespec='milliseconds')
def tone():
    b=io.BytesIO()
    with wave.open(b,'wb') as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(48000)
        one=b''.join(struct.pack('<h',round(11000*math.sin(2*math.pi*300*i/48000))) for i in range(160))
        w.writeframes(one*600)
    return b.getvalue()
def wav(body):
    with wave.open(io.BytesIO(body),'rb') as w:
        channels,width,hz,n=w.getparams()[:4]
        need((channels,width,hz)==(1,2,16000) and n>1000,'Voice did not record 16 kHz mono PCM')
        blob=w.readframes(n)
        need(len(blob)==2*n and any(blob),'Incomplete or silent voice frame')
        return {'rate':hz,'bits':width*8,'channels':channels,'samples':n}
def initial(name):
    n=3 if name=='three-jobs' else 2 if name.startswith('moved-') or name=='after-refresh' else 1
    live=[B] if name in ('steer','stop') else [A,B,C][:n]
    return live,[] if live==[B] else list(live)
class Fixture:
    def __init__(self,name,origin,row):
        self.name=name
        self.origin=origin
        self.row=row
        self.jobs,self.gates=initial(name)
        self.ts=int(1000*time.time())
        self.queue=[]
        self.sockets=[]
        self.gets=Counter()
        self.absent=Counter()
        self.last_runs=None
        self.last_dash=None
        row.update(name=name,ok=False,started=clock(),controls=[],speech=[],actions=[],unexpected=[],errors=[])
        self.cli={'key':'codex','display_name':'Codex','binary':'codex','enabled_for_council':True,
          'council_eligible':True,'work_eligible':True,'health':{'status':'active','since':clock()},
          'signed_in':True,'auth':'signed_in'}
    def status(self,j):
        if j not in self.jobs:return 'completed'
        return 'awaiting_human' if j in self.gates else 'executing'
    def view(self,j):
        return {'session':{'id':j,'workflow_id':'feature','problem':TITLES[j],'status':self.status(j),'unit_ix':1,
            'clis':['codex'],'power':None,'created_at':clock()},
            'units':[{'id':j+':'+stage,'session_id':j,'ord':i,'status':'done' if i==0 else 'distributed',
                 'phase_ref':stage,'stage':stage,'description':''} for i,stage in [(0,'plan'),(2,'build')]]}
    def system(self):
        rows=[]
        for j in self.jobs:
            rows.append(dict(runId=j,title=TITLES[j],status=self.status(j),liveness='waiting_on_you' if j in self.gates else 'working',
                reason='',phase='build',unitOrd=2,seat='codex',lastEventAt=None,evidence=None,quietForMs=None,quietAfterMs=1,stallAfterMs=1,createdAt=None))
        return dict(checkedAt=clock(),budgetMs=1,tookMs=1,level='green',attention=[],governance=[],runs=rows,
            clis=[dict(cli='codex',label='Codex',state='signed_in',stateReason=None,canSignIn=True,councilEligible=True,
              workEligible=True,version='1',versionPin=None,governanceClass=None,governanceMode=None,transport=None,
              sandbox='container',lastError=None,stats=None,details={})],
            infra=[dict(key='load',label='Load',state='ok',reason='Test load',remedy=None,checkedAt=clock(),durationMs=1,details=dict(load1=1,cores=4))])
    def answer(self,path):
        self.gets[path]+=1
        if path=='/health':return {'status':'ok','ping':'pong','version':'voice-fixture','capabilities':dict(deliverGate=True,
            revisesPr=True,chatIdOnLaunch=True,seatChipOnCreate=True,system=True,chatContext=True)}
        if path=='/system':
            self.last_dash=list(self.jobs)
            return self.system()
        if path=='/voice/status':return dict(local=True,ready=True,engine=dict(name='whisper.cpp',found=True,path='synthetic',install=None),
            model=dict(name='base.en',present=True,bytes=147964211,approxBytes=148897792,source='synthetic',download=None))
        if path=='/voice/dashboard':return dict(layout=None,widgets=[],updatedAt=None)
        if path=='/roster':return {'roster':[self.cli],'agents':[self.cli],'seats':[self.cli],'clis':[self.cli]}
        if path=='/settings':return {'settings':{'appearance':{'theme':'dark','accent_h':230,'accent_s':74,'accent_l':68}}}
        if path=='/runs':
            self.last_runs=list(self.jobs)
            return {'runs':[self.view(i) for i in self.jobs]}
        if path=='/projects':return {'projects':[]}
        if path=='/repos':return {'repos':[]}
        if path=='/workflows':return {'workflows':[]}
        if path=='/campaigns':return {'campaigns':[]}
        if path=='/chats':return {'chats':[]}
        if path=='/gates/decided':return {'decisions':[],'gates':[]}
        if path=='/standing-orders':return {'orders':[]}
        if path=='/deliveries/freeze':return {'frozen':False,'reason':None}
        m=re.fullmatch(r'/runs/(r-dark|r-hook|r-form)(?:/(gate|elicitation|events))?',path)
        if m:
            j,part=m.groups()
            if part is None:return {'run':self.view(j)}
            if part=='events':return dict(runId=j,total=0,returned=0,events=[])
            if part=='elicitation':return None
            if part=='gate' and j in self.gates:
                return dict(runId=j,ord=2,gateSeq=20+[A,B,C].index(j),gateKind='deliver',lifecycle='open',prompt='Deliver?',receivedAt='2026-11-25T00:00:00Z')
        raise KeyError(path)
    def close_a(self):
        need(self.sockets and A in self.gates,'No current job or WebSocket')
        self.gates.remove(A)
        self.jobs.remove(A)
        self.row['controls'].append([clock(),'event','Dark mode resumed elsewhere'])
        self.sockets[-1].send(json.dumps({'type':'resumed','session':A,'ord':2,'ts':int(time.time()*1000),'seq':51}))
    def socket(self,ws):
        if ws.url!='ws'+self.origin[4:]+'/ws':
            self.row['unexpected'].append('foreign WebSocket blocked')
            ws.close()
            return
        self.sockets.append(ws)
        ws.on_message(lambda message:self.row['unexpected'].append('client WebSocket message'))
    def route(self,route):
        req=route.request
        parts=urlsplit(req.url)
        if parts.scheme+'://'+parts.netloc!=self.origin:
            self.row['unexpected'].append('foreign request blocked')
            return route.abort()
        if not parts.path.startswith('/api/v1/'):
            if req.method=='GET':return route.continue_()
            self.row['unexpected'].append('blocked non-API write')
            return route.abort()
        path=parts.path[len('/api/v1'):]
        def reply(body,status=200):
            return route.fulfill(status=status,content_type='application/json',body=json.dumps(body))
        if req.method=='GET':
            try:return reply(self.answer(path))
            except KeyError:
                self.absent[path]+=1
                return reply({'error':'not in this synthetic fixture'},404)
        if req.method=='POST' and path=='/voice/transcribe':
            try:
                audio=wav(req.post_data_buffer or b'')
                need(len(self.queue)==1,'Unscripted microphone turn')
                text=self.queue.pop()
                self.row['speech'].append(dict(at=clock(),transcript=text,**audio))
                return reply({'text':text,'ms':120,'model':'base.en'})
            except Exception as e:
                self.row['errors'].append('audio: '+str(e)[:180])
                return reply({'error':'invalid recording'},400)
        try: body=json.loads(req.post_data or '{}')
        except (ValueError,UnicodeError):body={'unexpected':'non-json'}
        self.row['actions'].append({'time':clock(),'method':req.method,'path':path,'body':body})
        if req.method=='POST' and re.fullmatch(r'/runs/(r-dark|r-hook|r-form)/(gate|inject|cancel)',path):
            return reply({'status':'executing','ok':True})
        self.row['unexpected'].append(req.method+' '+path)
        return reply({'error':'unexpected simulated action'},400)
    def safe(self):
        need(not self.queue,'Unconsumed transcription')
        need(not self.row['unexpected'],'Unintended API request: '+str(self.row['unexpected'])[:140])
        need(not self.row['errors'],'Browser or audio error: '+str(self.row['errors'])[:220])
    def quiet(self):
        self.safe()
        need(not self.row['actions'],'Unexpected job, classifier, or chat write')
    def finish(self):
        self.row.update(finished=clock(),reads=dict(self.gets),auxiliary_404s=dict(self.absent),socket_count=len(self.sockets))

def observed(row,path,expected):
    events=row['actions']
    need(len(events)==1, 'Expected exactly one action, saw '+str(len(events)))
    event=events[0]
    need(event['method']=='POST' and event['path']==path, 'Wrong endpoint or job')
    body=event['body']
    need(body==expected and type(body.get('approve')) is bool and type(body.get('ord')) is int and type(body.get('gateSeq')) is int,
         'Wrong decision payload: '+str(body)[:162])

class Journey:
    def __init__(self,fixture,page,check,directory):
        self.f=fixture
        self.p=page
        self.by=page.get_by_test_id
        self.check=check
        self.dir=directory
        self.row=fixture.row
        self.undo=page.locator('.wk-voice-undo [data-testid="inline-undo"]')
        self.rec=self.by('voice-ask-record').last
    def wait(self,condition,why,seconds=9):
        until=time.monotonic()+seconds
        last_check=0
        while not condition():
            if time.monotonic()>until: raise AssertionError('Timed out: '+why)
            if time.monotonic()-last_check>1.8:
                self.check()
                last_check=time.monotonic()
            self.p.wait_for_timeout(90)
    def delay(self,ms):
        end=time.monotonic()+ms/1000
        while time.monotonic()<end:
            self.check()
            self.p.wait_for_timeout(max(1,min(1350,round((end-time.monotonic())*1000))))
    def step(self,what,val=''):
        self.row['controls'].append([clock(),what,val])
    def start(self):
        self.p.set_default_timeout(9500)
        self.p.goto(self.f.origin+'/',wait_until='domcontentloaded',timeout=20000)
        self.wait(lambda: self.f.sockets and self.f.last_runs==self.f.jobs,'synthetic connection and job list',12)
        self.delay(930)
        self.p.keyboard.press('Alt+KeyV')
        self.by('voice-modal').wait_for()
        self.step('Alt+V','Voice entry')
        need('not listening yet' in self.by('voice-mic-state').inner_text() and not self.row['speech'],'Mic active before consent')
        self.by('voice-entry-ask').locator('[data-ask-option="yes"]').click()
        mode=self.by('voice-ask-mode')
        mode.locator('[data-ask-option="space"]').click()
        mode.get_by_test_id('ask-confirm').click()
        self.wait(lambda: self.by('voice-mode').inner_text()=='Hold Space to talk','push to talk')
        self.wait(lambda:self.f.last_dash==self.f.jobs and all(self.f.gets['/runs/'+j+'/gate']>0 for j in self.f.gates),'job status and gate metadata')
        self.delay(450)
        self.step('Yes','Hold Space to talk')
        self.f.quiet()
    def utter(self,text,spoken=False):
        self.check()
        p=self.p
        self.step('spoken' if spoken else 'typed',text)
        count=len(self.row['speech'])
        prior=self.by('voice-line-you')
        recent=prior.count()
        start_ms=time.monotonic()
        if spoken:
            self.f.queue.append(text)
            button=self.by('voice-hold')
            button.hover()
            p.mouse.down()
            try:
                p.wait_for_timeout(890)
                need('Listening' in self.by('voice-mode').inner_text(),'Not recording in hold mode')
                need(len(self.row['speech'])==count,'Audio sent before release')
            finally:p.mouse.up()
            self.wait(lambda:len(self.row['speech'])==count+1 or self.row['errors'],'one transcribed hold')
        else:
            box=self.by('voice-type-input')
            box.fill(text)
            box.press('Enter')
        self.wait(lambda: prior.count() and text.lower() in prior.last.inner_text().lower() and prior.count()==recent+1,
                  'new transcript for '+text)
        self.row.setdefault('turn_ms',[]).append(round(1000*(time.monotonic()-start_ms)))
        p.wait_for_timeout(200)
        self.f.safe()
        need(len(self.row['speech'])==count+int(spoken),'Unexpected voice frame count')
    def prompt(self,kind,contains=None):
        node=self.by('voice-ask-'+kind)
        node.wait_for(state='visible')
        need(node.count()==1,'Duplicate decision cards')
        contents=node.inner_text()
        if contains:need(contains.lower() in contents.lower(),'Unexpected card '+contents[:290])
        self.step('card',contents[:245])
        self.f.quiet()
        need(self.undo.count()==0,'Action already scheduled')
        return contents
    def open_gate(self,spoken=True,reject=False):
        text=('reject' if reject else 'approve')+' the dark mode job'
        self.utter(text,spoken)
        word='Confirm: reject' if reject else 'Confirm: approve'
        card=self.prompt('gate',word)
        need('dark mode' in card.lower(),'Missing named decision target')
        return card
    def held(self,kind,card,words,spoken=True,clarify=True):
        node=self.by('voice-ask-'+kind)
        if clarify:
            count=self.by('voice-line-it').filter(has_text='Nothing is sent until you confirm').count()
        self.utter(words,spoken)
        if clarify:
            last=self.by('voice-line-it').last
            self.wait(lambda:last.count() and 'Nothing is sent until you confirm' in last.inner_text(),
                      'clarification after '+words)
            need(count or self.by('voice-line-it').filter(has_text='Nothing is sent until you confirm').count(),'Missing clarification')
        need(node.count()==1 and node.inner_text()==card,'An ambiguous reply changed or closed the pending card')
        need(self.undo.count()==0,'An ambiguous reply scheduled a job action')
        self.f.quiet()
    def cancel(self,spoken=False):
        self.utter('not that',spoken)
        self.wait(lambda:self.rec.count() and 'Not sent' in self.rec.inner_text(),'cancelled proposal')
        need(self.undo.count()==0 and not self.p.locator('.wk-voice-ask').count(),'Cancellation left a pending action')
        self.f.quiet()
    def sent(self,approve,deliberate=True,prefix=None):
        before=time.monotonic()
        if deliberate:self.utter('confirm',True)
        else:self.utter(prefix,True)
        self.undo.wait_for(state='visible',timeout=4500)
        self.step('undo visible',self.undo.inner_text()[:162])
        self.delay(2700)
        self.f.quiet()
        self.wait(lambda:bool(self.row['actions']),'gate post after actual Undo interval',12)
        delta=time.monotonic()-before
        self.delay(690)
        need(delta>=9.9,'Approval sent before the Undo interval')
        expected={'approve':approve,'input':'voice','ord':2,'gateSeq':20}
        if not approve:expected.update(action='request_changes',amend='Add tests')
        observed(self.row,'/runs/'+A+'/gate',expected)
        receipt=self.rec.inner_text()
        need(('Approved by you' if approve else 'Sent back by you') in receipt and 'sending in' not in receipt,'No final receipt: '+receipt)
        self.step('receipt',receipt)
        self.row['elapsed_from_confirm_start_s']=round(delta,2)
        self.row['unexpected_approval_reproduced']=not deliberate
        self.f.safe()
    def undo_confirm(self,word,spoken=False):
        self.utter(word,spoken)
        self.undo.wait_for(state='visible',timeout=3550)
        self.f.quiet()
        self.undo.get_by_test_id('inline-undo-button').click()
        self.wait(lambda:not self.undo.count() and 'Undone' in self.rec.inner_text(),'undo receipt')
        self.step('undo confirmed',self.rec.inner_text())
        self.f.quiet()
    def stale(self,name):
        card=self.open_gate()
        last=self.f.gets['/runs']
        self.f.close_a()
        self.wait(lambda:self.f.gets['/runs']>last and A not in self.f.last_runs,'runs refresh after resolution',8)
        if name=='after-refresh':
            self.wait(lambda:self.f.last_dash is not None and A not in self.f.last_dash,'dashboard poll after resolution',28)
            need(B in self.f.last_dash and B in self.f.last_runs,'Missing second decision during the refresh')
            self.step('dashboard refreshed','Only Webhook remains')
        if name.startswith('closed-'):
            phrase=GONE[int(name[-1])]
            if self.by('voice-job-close').count():
                self.by('voice-job-close').click()
                self.by('voice-job').wait_for(state='hidden')
            self.utter(phrase,True)
            self.wait(lambda:re.search(r'Nothing (is|was) sent',self.by('voice-line-it').last.inner_text()),'no decision or chat fallback')
            self.f.quiet()
            if not self.by('voice-ask-gate').count():
                need('Not sent' in self.rec.inner_text(),'Missing refusal')
                return
        else:
            phrase=MOVED[int(name[-1]) if name.startswith('moved-') else 0]
            self.held('gate',card,phrase,True)
        self.utter('confirm',True)
        self.wait(lambda:self.rec.count() and 'moved on' in self.rec.inner_text(),'stale decision refusal')
        self.step('refused',self.rec.inner_text())
        need(not self.by('voice-ask-gate').count() and not self.undo.count(),'Stale confirmation scheduled a write')
        if name in ('after-refresh','three-jobs'):self.delay(10400)
        self.f.quiet()
    def run(self,name):
        self.start()
        if name.startswith('prefix-'):
            self.open_gate()
            self.sent(True,False,MIXED[0] if name=='prefix-yes' else SEND)
            return
        if name=='mixed-and-revise':
            first=self.open_gate()
            for phrase in MIXED:self.held('gate',first,phrase)
            self.cancel(True)
            self.utter(SEND,True)
            self.prompt('gate','Add tests')
            self.sent(False)
        elif name=='plain-approval':
            self.open_gate()
            self.sent(True)
        elif name=='replace-rejection':
            self.open_gate(reject=True)
            self.utter('approve it',True)
            self.prompt('gate','Confirm: approve')
            self.sent(True)
        elif name=='undo':
            self.open_gate()
            self.undo_confirm('confirm',True)
            self.delay(10400)
            self.f.quiet()
        elif name in ('steer','stop'):
            self.utter('show me the webhook retries job',True)
            self.by('voice-job').wait_for()
            need(self.by('voice-job').get_attribute('data-run')==B,'Wrong job preview')
            if name=='steer':self.utter('tell it to keep the old URL working',True)
            else:
                self.utter('stop it',True)
                self.prompt('stopReason')
                self.utter('because it is pointed at the wrong repo',True)
            first=self.prompt(name)
            for phrase in [MIXED[0],SEND]:self.held(name,first,phrase)
            self.cancel(True)
            self.delay(10400 if name=='stop' else 800)
            self.f.quiet()
        elif name=='hold-long-replies':
            first=self.open_gate()
            for phrase in CAUTION:self.held('gate',first,phrase,False)
            self.cancel()
        elif name=='complete-replies':
            for i,phrase in enumerate(CONFIRM+[w.upper()+'!' for w in CONFIRM]+ACCEPT):
                self.open_gate(False)
                self.undo_confirm(phrase)
            self.delay(10400)
            self.f.quiet()
        else:self.stale(name)
        self.f.safe()

INIT="""
(() => {
 const s=window.speechSynthesis;
 if(s){
   s.speak=u=>setTimeout(()=>u.onend?.(new Event('end')),30);
   s.cancel=()=>{};
 }
})();
"""
def describe(exc):
    # Report only a bounded reason, never a Playwright stack or a runner path.
    message = str(exc).split('Call log:')[0].splitlines() or ['unknown error']
    return type(exc).__name__ + ': ' + re.sub(r'(?<!\S)/\S+', '[path]', message[0])[:330]


def exercise(origin, control, env, top, out):
    from playwright.sync_api import sync_playwright
    from importlib.metadata import version

    out['playwright_version'] = version('playwright')
    out['simulated'] = ['Chromium fake capture device', 'transcription responses to actual recordings',
                        'speech synthesis completion', 'job REST and WebSocket events']
    out['actual'] = ['installed static bundle', 'browser rendering and input', 'audio encoding',
                     'decision cards', 'request paths and payloads', 'Undo UI and timers']
    audio = top / 'synthetic.wav'
    audio.write_bytes(tone())
    args = ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream',
            '--use-file-for-fake-audio-capture=' + str(audio), '--disable-background-networking',
            '--disable-component-update', '--no-first-run', '--disable-sync', '--no-proxy-server']
    with sync_playwright() as pw:
        browser = pw.chromium.launch(headless=True, args=args, env=env, timeout=23000)
        out['browser'] = 'Chromium ' + browser.version
        try:
            for name in cases()['control' if control else 'installed']:
                print('Starting', name, clock(), flush=True)
                row = {}
                out['results'].append(row)
                fixture = Fixture(name, origin, row)
                deadline = time.monotonic() + 180

                def check():
                    need(time.monotonic() < deadline, 'Scenario exceeded three minutes')

                ctx = browser.new_context(viewport={'width': 1440, 'height': 900}, device_scale_factor=1,
                                          service_workers='block', permissions=['microphone'], locale='en-US')
                page = None
                try:
                    ctx.route('**/*', fixture.route)
                    ctx.route_web_socket('**/*', fixture.socket)
                    ctx.add_init_script(INIT)
                    page = ctx.new_page()
                    page.on('pageerror', lambda e: row['errors'].append(describe(e)))
                    page.on('dialog', lambda d: (row['errors'].append('unexpected browser dialog'), d.dismiss()))
                    journey = Journey(fixture, page, check, top)
                    journey.run(name)
                    journey.delay(620)
                    fixture.safe()
                    if name not in ('complete-replies', 'hold-long-replies'):
                        need(row['speech'], 'No recorded input')
                except Exception as exc:
                    row['failure'] = describe(exc)
                    if page and not page.is_closed():
                        try:
                            row['visible_tail'] = page.locator('body').inner_text(timeout=1800)[-700:]
                        except Exception:
                            pass
                finally:
                    ctx.close()
                    fixture.finish()
                try:
                    fixture.safe()
                    writes = ('prefix-yes', 'prefix-send', 'mixed-and-revise', 'plain-approval', 'replace-rejection')
                    need(len(row['actions']) == int(name in writes), 'Late action or missing request')
                except Exception as exc:
                    row.setdefault('failure', describe(exc))
                row['ok'] = 'failure' not in row
                print('Checked', name, 'OK' if row['ok'] else 'FAILED',
                      'speech', len(row['speech']), 'actions', len(row['actions']), flush=True)
        finally:
            browser.close()


def selftest(dist):
    """Pure fixture tests. No subprocess, sockets, microphone, browser or HTTP."""
    checks=[]
    def passes(label,test):
        need(test,label)
        checks.append(label)
    def must_fail(label,operation):
        try:operation()
        except (AssertionError,KeyError,wave.Error,EOFError):
            checks.append(label)
            return
        raise AssertionError('Failure not detected: '+label)
    matrix=cases()['installed']
    passes('Unique case identifiers',len(matrix)==len(set(matrix))==16 and len(cases()['control'])==2)
    passes('Independent reply sets',not set(CAUTION).intersection(CONFIRM+ACCEPT))
    selectors=(dist/'testid-inventory.json').read_text()
    required=['voice-modal','voice-mic-state','voice-entry-ask','voice-mode','voice-hold','voice-type',
         'voice-job','voice-job-close','voice-ask-record','inline-undo','inline-undo-button','ask-confirm']
    passes('Static Voice and Undo selectors in registry inventory',all(s in selectors for s in required if s!='voice-entry-ask'))
    bundled=set()
    for chunk in (dist/'assets').glob('*.js'):
        content=chunk.read_bytes()
        bundled.update(s for s in required if s.encode() in content)
    passes('All selected labels including the entry AskCard in built JavaScript',set(required)==bundled)
    f=Fixture('after-refresh','http://127.0.0.1:0',{})
    class WS:
        def send(self,s):self.frame=json.loads(s)
    ws=WS()
    f.sockets.append(ws)
    passes('Two jobs before resolution',[x['session']['id'] for x in f.answer('/runs')['runs']]==[A,B])
    passes('Both dashboard entries present',[x['runId'] for x in f.answer('/system')['runs']]==[A,B])
    passes('Two distinct gates',f.answer('/runs/'+A+'/gate')['gateSeq']==20 and f.answer('/runs/'+B+'/gate')['gateSeq']==21)
    f.close_a()
    passes('Only A resumed',ws.frame['type']=='resumed' and ws.frame['session']==A)
    must_fail('Retired A unavailable',lambda:f.answer('/runs/'+A+'/gate'))
    passes('B remains open',f.answer('/runs/'+B+'/gate')['gateSeq']==21)
    passes('Dashboard and run list refresh',len(f.answer('/system')['runs'])==len(f.answer('/runs')['runs'])==1 and f.last_runs==f.last_dash==[B])
    passes('Fake source is 48 kHz',wave.open(io.BytesIO(tone())).getframerate()==48000)
    must_fail('Unresampled capture refused',lambda:wav(tone()))
    must_fail('Non-audio refused',lambda:wav(b'not a wav'))
    def fixture_wav(nonempty):
        data=io.BytesIO()
        with wave.open(data,'wb') as w:
            w.setnchannels(1)
            w.setsampwidth(2)
            w.setframerate(16000)
            w.writeframes((b'\x01\x01' if nonempty else b'\x00\x00')*7500)
        return data.getvalue()
    passes('Resampled 16 kHz PCM accepted',wav(fixture_wav(True))['samples']==7500)
    must_fail('Silent hold refused',lambda:wav(fixture_wav(False)))
    body={'approve':True,'input':'voice','ord':2,'gateSeq':20}
    path='/runs/'+A+'/gate'
    class Request:
        def __init__(self,route):
            self.url=route
            self.method='POST'
            self.post_data=json.dumps(body)
    class Route:
        def __init__(self,url):
            self.request=Request(url)
            self.status=None
        def abort(self):self.status='blocked'
        def fulfill(self,**kw):self.status=kw['status']
    blocked=Route('https://example.invalid/api/v1/runs/r-dark/gate')
    f.route(blocked)
    passes('Nonfixture origin blocked',blocked.status=='blocked')
    must_fail('Unexpected request never passes',f.safe)
    f=Fixture('plain-approval','http://127.0.0.1:0',{})
    good=Route(f.origin+'/api/v1'+path)
    f.route(good)
    observed(f.row,path,body)
    passes('Named Voice action allowed in fixture',good.status==200)
    must_fail('Wrong target detected',lambda:observed(f.row,'/runs/'+B+'/gate',body))
    must_fail('Wrong direction detected',lambda:observed(f.row,path,dict(body,approve=False)))
    must_fail('Missing voice annotation detected',lambda:observed(f.row,path,{'approve':True,'ord':2,'gateSeq':20}))
    must_fail('Wrong decision revision detected',lambda:observed(f.row,path,dict(body,gateSeq=21)))
    must_fail('Wrong job step detected',lambda:observed(f.row,path,dict(body,ord=1)))
    must_fail('Unwanted job action detected',f.quiet)
    f.route(good)
    must_fail('Duplicate action detected',lambda:observed(f.row,path,body))
    f=Fixture('closed-1','http://127.0.0.1:0',{})
    f.route(Route(f.origin+'/api/v1/chats'))
    must_fail('Chat fallback detected',f.safe)
    return checks
