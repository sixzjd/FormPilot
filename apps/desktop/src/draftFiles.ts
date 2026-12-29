import { dialog, ipcMain, type BrowserWindow } from 'electron';
import { randomUUID } from 'node:crypto';
import { readFile, rename, stat, unlink, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { validateDraft } from './draft';

const limit = 2 * 1024 * 1024;
const filters = [{name:'FormPilot 草稿',extensions:['json']}];

export function installDraftFiles(win:BrowserWindow) {
  // Only main knows the path. A renderer may overwrite only its active file.
  let current: {id:string; path:string; mtime:number} | undefined;
  async function remember(path:string) {
    current = {path,id:randomUUID(),mtime:(await stat(path)).mtimeMs};
    return {id:current.id,name:basename(path)};
  }
  ipcMain.handle('draft:open', async () => {
    const result = await dialog.showOpenDialog(win,{title:'打开',filters,properties:['openFile']});
    const path = result.filePaths[0];
    if (result.canceled || !path) return null;
    const info = await stat(path);
    if (!info.isFile() || !/\.json$/i.test(path) || info.size>limit) throw new Error('请选择不超过 2 MB 的 JSON 草稿。');
    let data:unknown;
    try { data = JSON.parse(await readFile(path,'utf8')); }
    catch { throw new Error('读取草稿失败，请检查文件内容和读取权限。'); }
    const draft = validateDraft(data);
    return {draft,file:await remember(path)};
  });
  ipcMain.handle('draft:save', async (_e,raw:unknown,id?:string) => {
    const draft = validateDraft(raw);
    const body = JSON.stringify(draft,null,2)+'\n';
    if (Buffer.byteLength(body)>limit) throw new Error('草稿超过 2 MB，无法保存。');
    let path:string;
    if (id && current?.id===id) {
      path=current.path;
      if ((await stat(path).catch(()=>null))?.mtimeMs!==current.mtime)
        throw new Error('原文件已移动或修改，请使用「另存为…」。');
    } else {
      const name = draft.title.replace(/[\\/:*?"<>|\x00-\x1f]/g,'_').trim().slice(0,64);
      const result = await dialog.showSaveDialog(win,{title:'保存草稿',filters,
        defaultPath:(name || 'FormPilot')+' 草稿.json',properties:['createDirectory','showOverwriteConfirmation']});
      if (result.canceled || !result.filePath) return null;
      path=result.filePath;
      if (!/\.json$/i.test(path)) throw new Error('请使用 .json 扩展名保存草稿。');
    }
    const tmp=join(dirname(path),'.formpilot-'+randomUUID()+'.tmp');
    try {
      await writeFile(tmp,body,{flag:'wx',mode:0o600});
      await rename(tmp,path);
    } catch {
      await unlink(tmp).catch(()=>{});
      throw new Error('保存失败，请检查文件夹权限或另存到其他位置。');
    }
    return remember(path);
  });
}
