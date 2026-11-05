import { contextBridge, ipcRenderer } from "electron";
contextBridge.exposeInMainWorld(
  "ownerSetup",
  Object.freeze({
    inspect: () => ipcRenderer.invoke("pos-owner-setup:inspect"),
    enroll: (request: unknown) =>
      ipcRenderer.invoke("pos-owner-setup:enroll", request),
  }),
);
