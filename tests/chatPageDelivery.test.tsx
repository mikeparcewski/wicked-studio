import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { PageChat, askPage } from '../src/components/chat/PageChat.js';
import { useCapabilities } from '../src/store/capabilities.js';
import { usePageChat } from '../src/store/pageChat.js';
import { useLiveChatsStore } from '../src/store/liveChats.js';
import { useSessionDrafts } from '../src/store/sessionDrafts.js';
import { pageChatSessionKey } from '../src/board/pageChat.js';
import { readAskSession, writeAskSession } from '../src/store/askSession.js';
import { clearCachedRoster, setCachedRoster } from '../src/store/rosterCache.js';
import { resetCatalogV2 } from '../src/store/catalogV2.js';
import type { RosterSeat } from '../src/api/types.js';
import catalog from './fixtures/workflowCatalogV2-rig.json';

const q = 'Analyze the first example';
const oldChat='returning-chat';
const key=pageChatSessionKey('evaluate');
const original=useCapabilities.getState();
let sent: { text: string; targets:string[];context?: { page?:string } }[];
let release: () => void;
let held: Promise<void>;
let user='codex';
const host={ knows: 'Visible checks', data:()=>['Run A'] };
const admission={ scoped:{ ok:true }, unscoped:{ ok:true } };
const roster=['codex','claude'].map(key=>({key,name:key,signed_in:true,work_eligible:true,enabled_for_council:true,chat_admission:admission}));
const focus={key:'eval:first',label:'Summary A',lines:['Run A only']};
const nextFocus={key:'eval:second',label:'Summary B',lines:['Run B only']};
function pane(){return render(<PageChat kind="evaluate" runs={[]} navigate={vi.fn()} variant="column" provider={host} />)}
beforeEach(()=>{
  window.history.replaceState(null,'','/testing/evals');
  sessionStorage.clear();localStorage.clear();sent=[];user='codex';
  held=new Promise(resolve=>{release=resolve});
  usePageChat.setState({open:{},focus:{},seed:{},gen:{}});
  useLiveChatsStore.setState({sessions:{},retired:new Set()});
  setCachedRoster(roster as unknown as RosterSeat[]);
  useCapabilities.setState({loaded:true,chatList:true,chatContext:true,chatJobProposals:true,workflowCatalogV2:true});
  writeAskSession({chatId:oldChat,title:'Original',cli:user,seeded:true},key);
  vi.stubGlobal('fetch',vi.fn(async(input:string,init?:RequestInit)=>{
    const path=new URL(input,window.location.href).pathname.replace(/^\/api\/v1/,'');
    const body=JSON.parse(String(init?.body??'{}'));
    if (init?.method==='POST' && path==='/chats') {
      user=body.primary;return Response.json({chatId:body.chatId,seats:[{cliKey:user,ok:true}],scope:{kind:'system',repos:[]}})
    }
    if (init?.method==='POST' && path.endsWith('/messages')) {
      sent.push(body);await held;return Response.json({seats:[user],turnId:'turn-x'});
    }
    if(path==='/roster')return Response.json({roster});
    if(path==='/projects')return Response.json({projects:[]});
    if(path==='/repos')return Response.json({repos:[]});
    if(path==='/workflows/catalog')return Response.json(catalog);
    if(path.endsWith('/messages'))return Response.json({chat:{id:path.split('/')[2],cli:user,title:'Original',status:'open'},messages:[],attachments:[]});
    if(path.startsWith('/chats/'))return Response.json({seats:[user],scope:{kind:'system',repos:[]}});
    return Response.json({},{status:404})
  }));
});
afterEach(()=>{
  release();cleanup();vi.unstubAllGlobals();useSessionDrafts.setState({drafts:{}});
  useCapabilities.setState(original,true);resetCatalogV2();clearCachedRoster();
  sessionStorage.clear();localStorage.clear();window.history.replaceState(null,'','/');
});
async function start(){
  pane();
  act(()=>askPage('evaluate',{text:q,focus,send:true}));
  await waitFor(()=>expect(sent.length).toBe(1));
}
async function finish(){await act(async()=>{release();await held;await new Promise(r=>setTimeout(r,8))})}
it('New chat survives a late acknowledgement for the old page',async()=>{
  await start();fireEvent.click(screen.getByTestId('page-chat-new'));
  expect(readAskSession(key)).toBeNull();
  await finish();expect(readAskSession(key)).toBeNull();
});
it('Resume survives a late acknowledgement for the old page',async()=>{
  await start();act(()=>usePageChat.getState().resume('evaluate','second-chat','Second'));
  await finish();expect(readAskSession(key)?.chatId).toBe('second-chat');
});
it('Late success cannot discard a different focused check',async()=>{
  await start();act(()=>askPage('evaluate',{focus:nextFocus,text:'Follow up on B'}));
  await finish();expect(usePageChat.getState().focus.evaluate?.key).toBe(nextFocus.key);
});
it('Sending a prepared question clears the sent text on an existing conversation',async()=>{
  await start();await finish();
  expect(sent[0]?.text).toBe(q); expect(useSessionDrafts.getState().drafts['chatws:'+oldChat]??'').toBe('');
});
it('Page context states the observed live count or omits it',async()=>{
  useLiveChatsStore.getState().upsert('other-chat',['codex']);
  await start();await finish();expect(sent[0]?.context?.page).toContain('Run A only');
  expect(sent[0]?.context?.page).not.toContain('live chat sessions this client knows about: 0');
});
it('Pending Analyze command cannot follow New chat when no helper was ready',()=>{
  usePageChat.getState().ask('evaluate',{text:q,focus,send:true});
  usePageChat.getState().fresh('evaluate');expect(usePageChat.getState().seed.evaluate?.send).not.toBe(true);
});
it('One deliberate message has one target and one focus',async()=>{
  await start();await finish();expect(sent.length).toBe(1);expect(sent[0]?.targets).toEqual(['codex']);
  expect(sent[0]?.context?.page).toContain('Run A only');expect(sent[0]?.context?.page).not.toContain('Run B only');
});

it('a daemon without chat context receives no page field',async()=>{
  useCapabilities.setState({chatContext:false});
  await start();await finish();expect(sent[0]?.context).toBeUndefined();
});
it('active theme preview in this conversation is included without saving it',async()=>{
  const {useAppearanceStore}=await import('../src/theming/appearance.js');
  const st=useAppearanceStore.getState();
  st.startPreview({name:'Willow',seat:'Codex',chatId:oldChat,pid:'returning-chat:t1',patch:{theme:'wicked-dark',accent_h:45}});
  try{
    await start();await finish();
    expect((sent[0]?.context as { appearance?:object })?.appearance).toMatchObject({theme:'wicked-dark',accent_h:45,previewOf:'Willow'});
  }finally{st.endPreview()}
});
it('a person can keep unrelated draft text when Analyze is selected',async()=>{
  useSessionDrafts.getState().setDraft('chatws:'+oldChat,'An unsent note');
  pane();await screen.findByRole('textbox');
  act(()=>askPage('evaluate',{text:q,focus,send:true}));
  await waitFor(()=>expect(useSessionDrafts.getState().drafts['chatws:'+oldChat]).toContain(q));
  await finish();
  expect(sent.length).toBe(0);
  expect(useSessionDrafts.getState().drafts['chatws:'+oldChat]).toContain('An unsent note');
});
