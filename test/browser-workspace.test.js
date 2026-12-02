import assert from 'node:assert/strict';
import test from 'node:test';
import { importWorkspace, recoverWorkspace } from '../src/browser-workspace.js';

test('browser import preserves unknown data and skips existing IDs', () => {
  const account = { projects: [{ id: 'shared', title: 'Cloud title' }], folders: [] };
  const browser = { projects: [{ id: 'shared', title: 'Browser title' }, { id: 'legacy', extension: { keep: true } }],
    folders: [{ id: 'archive', name: 'Archive' }] };
  const imported = importWorkspace(account, browser);
  assert.deepEqual(imported, { projects: [account.projects[0], browser.projects[1]], folders: browser.folders });
  assert.equal(importWorkspace(imported, browser), imported);
});

test('stale edits recover as importable copies alongside existing browser projects', () => {
  const saved = { projects: [{ id: 'existing', title: 'Saved version' }, { id: 'untouched' }],
    folders: [{ id: 'folder', name: 'Account folder' }] };
  const current = { projects: [{ ...saved.projects[0], title: 'Unsaved revision', folderId: 'folder' }, saved.projects[1]],
    folders: saved.folders };
  const browser = { projects: [{ id: 'existing', title: 'Browser version' }], folders: [{ id: 'folder', name: 'Local folder' }] };
  let id = 0;
  const recovered = recoverWorkspace(current, saved, browser, () => 'recovered-' + ++id);
  assert.deepEqual(recovered, {
    projects: [browser.projects[0], { id: 'recovered-2', title: 'Unsaved revision', folderId: 'recovered-1' }],
    folders: [browser.folders[0], { id: 'recovered-1', name: 'Account folder' }],
  });
  assert.equal(importWorkspace(saved, recovered).projects.at(-1).title, 'Unsaved revision');
});
