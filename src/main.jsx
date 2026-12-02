import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { AccountContext, AccountDialog, accountRequest } from './account.jsx';
import { importWorkspace, readBrowserWorkspace, recoverWorkspace, writeBrowserWorkspace } from './browser-workspace.js';
import { copyPage, newDesign, uid } from './design.js';
import { Dashboard } from './dashboard.jsx';
import { Editor } from './editor.jsx';
import { Studio } from './studio.jsx';
import './style.css';
import './workspace.css';
import './editor.css';
import './studio.css';

function Workspace({ account, initial, cloudAvailable, authenticate, signOut }) {
  const [data, setData] = useState(() => account ? initial : readBrowserWorkspace({ strict: false }));
  const [active, setActive] = useState(() => location.hash.slice(1));
  const [accountOpen, setAccountOpen] = useState(false);
  const [saveError, setSaveError] = useState(null);
  const [saving, setSaving] = useState(false);
  const lastSaved = useRef(data);
  const revision = useRef(initial?.revision ?? 0);
  const unsaved = data !== lastSaved.current;
  const { projects, folders, chats = [] } = data;
  const openAccount = cloudAvailable ? () => setAccountOpen(true) : null;

  useEffect(() => {
    const sync = () => setActive(location.hash.slice(1));
    window.addEventListener('hashchange', sync);
    return () => window.removeEventListener('hashchange', sync);
  }, []);
  useEffect(() => {
    if (!unsaved || saving || saveError) return;
    if (!account) {
      try {
        writeBrowserWorkspace(data);
        lastSaved.current = data;
      } catch {
        setSaveError(new Error('Browser storage is full or unavailable. Recent edits may be lost on reload.'));
      }
      return;
    }
    const timer = setTimeout(async () => {
      setSaving(true);
      try {
        const result = await accountRequest('workspace', { account, method: 'PUT',
          body: { ...data, revision: revision.current } });
        revision.current = result.revision;
        lastSaved.current = data;
      } catch (failure) {
        setSaveError(failure.status ? failure : new Error('Forme could not reach your account. Check your connection and try again.'));
      } finally {
        setSaving(false);
      }
    }, 250);
    return () => clearTimeout(timer);
  }, [account, data, unsaved, saving, saveError]);
  useEffect(() => {
    if (!unsaved || (!account && !saveError)) return;
    const warn = (event) => {
      if (data === lastSaved.current) return;
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [account, data, saveError, unsaved]);

  function setProjects(update) {
    setData((previous) => ({ ...previous, projects: update(previous.projects) }));
  }
  function open(id) {
    location.hash = id;
    setActive(id);
    window.scrollTo(0, 0);
  }
  function store(design) {
    setProjects((previous) => [{ ...design, updated: Date.now() }, ...previous.filter((item) => item.id !== design.id)]);
  }
  function chatForDesign(design) {
    return chats.find((item) => item.turns.some((turn) => turn.concept?.id === (design.conceptId ?? design.id)));
  }
  function openDesign(design) {
    const relatedChat = chatForDesign(design) ?? chat;
    open(`edit/${relatedChat?.id ?? ''}/${design.id}`);
  }
  function openDraft(draft) {
    store(draft);
    openDesign(draft);
  }
  function addTurn(id, turn) {
    setData((previous) => {
      const history = previous.chats ?? [];
      const chat = history.find((item) => item.id === id);
      return { ...previous, chats: [{
        id, title: chat?.title ?? turn.text.replace(/\s+/g, ' ').slice(0, 88),
        updated: Date.now(), turns: [...(chat?.turns ?? []), turn],
      }, ...history.filter((item) => item.id !== id)] };
    });
  }
  function openConcept(chatId, concept) {
    const existing = projects.find((item) => !item.trashed && (item.id === concept.id || item.conceptId === concept.id));
    const draft = existing ?? (projects.some((item) => item.id === concept.id)
      ? { ...newDesign(concept), conceptId: concept.id } : concept);
    if (!existing) store(draft);
    open(`edit/${chatId}/${draft.id}`);
  }
  function importBrowser() {
    const merged = importWorkspace(data, readBrowserWorkspace());
    setData(merged);
    return merged !== data;
  }
  function recover() {
    try {
      const recovered = recoverWorkspace(data, lastSaved.current, readBrowserWorkspace(), uid);
      writeBrowserWorkspace(recovered);
      lastSaved.current = data;
      location.reload();
    } catch {
      setSaveError(Object.assign(new Error('Browser storage is full or unavailable. The unsaved changes are still open.'), { status: saveError.status }));
    }
  }
  let hasBrowserProjects = false;
  if (accountOpen && account) {
    try {
      const browser = readBrowserWorkspace();
      hasBrowserProjects = !!(browser.projects.length || browser.folders.length || browser.chats.length);
    } catch {
      hasBrowserProjects = true;
    }
  }
  const conflict = [401, 409].includes(saveError?.status);
  const [route, chatId, projectId] = active.split('/');
  const home = route === 'home';
  const design = projects.find((item) => item.id === (route === 'edit' ? projectId : active) && !item.trashed);
  const chat = chats.find((item) => item.id === chatId) ?? (design && chatForDesign(design));
  const mode = home ? 'home' : route === 'edit' || design ? 'edit' : 'ideate';
  const goHome = () => open(chat ? `home/${chat.id}` : 'home');
  const saveStatus = saveError ? 'Unsaved changes' : account ? (unsaved ? 'Saving to your account' : 'Saved to your account') : 'Saved in this browser';
  return <AccountContext.Provider value={{ account, openAccount }}>
    <Studio mode={mode} chat={chat} chats={chats} addTurn={addTurn} open={open} goHome={goHome}
      openConcept={openConcept} referenceOpen={route === 'ideate' && projectId === 'reference'} projects={projects} design={design}
      renderHome={(openReference) => <Dashboard projects={projects} folders={folders} openReference={openReference} createFolder={(name) => {
        const folder = { id: uid(), name };
        setData((previous) => ({ ...previous, folders: [...previous.folders, folder] }));
        return folder.id;
      }} openDesign={openDesign} create={(format, folderId) => {
        openDraft({ ...newDesign(format), folderId });
      }} duplicate={(item) => store({
        ...item, id: uid(), title: `${item.title} copy`, starred: false, pages: item.pages.map(copyPage),
      })} update={(id, patch) => setProjects((previous) => previous.map((item) => item.id === id ? { ...item, ...patch } : item))} />}>
      {design && <Editor key={design.id} design={design} save={store} createFromChat={openDraft} goHome={goHome}
        openReference={() => open(`ideate/${chat?.id ?? ''}/reference`)}
        storageError={!!saveError} saveStatus={saveStatus} />}
    </Studio>
    {saveError && <div className="storage-error" role="alert"><span>{saveError.message}</span>
      {conflict ? <button onClick={recover}>Keep changes in this browser and reload</button> :
        <button onClick={() => setSaveError(null)}>Retry save</button>}</div>}
    {accountOpen && <AccountDialog account={account} close={() => setAccountOpen(false)}
      authenticate={authenticate} signOut={signOut} importBrowser={importBrowser} hasBrowserProjects={hasBrowserProjects}
      unsaved={unsaved && (!!account || !!saveError)} />}
  </AccountContext.Provider>;
}

function App() {
  const [session, setSession] = useState(null);
  const [workspace, setWorkspace] = useState(null);
  const [loadError, setLoadError] = useState('');

  useEffect(() => {
    accountRequest('session').then(({ account }) => setSession({ account, available: true }))
      .catch(() => setSession({ account: null, available: false }));
  }, []);
  const account = session?.account;
  useEffect(() => {
    if (!account || loadError || workspace?.accountId === account.id) return;
    let active = true;
    accountRequest('workspace', { account }).then((data) => {
      if (active) setWorkspace({ ...data, accountId: account.id });
    }).catch((error) => {
      if (active) setLoadError(error.message || 'Your workspace could not be opened.');
    });
    return () => { active = false; };
  }, [account, workspace, loadError]);

  async function authenticate(action, values) {
    const { account } = await accountRequest(action, { method: 'POST', body: values });
    location.hash = '';
    setSession({ account, available: true });
  }

  async function signOut() {
    await accountRequest('sign-out', { method: 'POST', account });
    location.hash = '';
    setWorkspace(null);
    setSession({ account: null, available: true });
  }

  if (!session || (account && workspace?.accountId !== account.id)) {
    return <main className="workspace-loading">
      {loadError ? <>
        <p role="alert">{loadError}</p>
        <button className="outline" onClick={() => setLoadError('')}>Retry loading projects</button>
        <button className="outline" onClick={() => location.reload()}>Reload Forme</button>
      </> : <p role="status">Opening Forme…</p>}
    </main>;
  }
  return <Workspace key={account?.id ?? 'browser'} account={account} initial={workspace} cloudAvailable={session.available}
    authenticate={authenticate} signOut={signOut} />;
}

createRoot(document.getElementById('root')).render(<App />);
