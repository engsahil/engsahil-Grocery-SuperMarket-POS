import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { defaultWorkspace, normalizeWorkspace } from "./model.mjs";

/**
 * A small, dependency-free, atomically-written JSON store.
 *
 * Local/self-hosted deployments use a persistent file. A serverless deployment
 * must provide a persistent store adapter (or a durable volume); an ephemeral
 * /tmp file is never presented as a production database.
 */
export class JsonStore {
  constructor(filePath) {
    this.filePath = resolve(filePath);
    this.data = { version: 1, clients: [], workspaces: {}, revisions: {}, sessions: [] };
    this.queue = Promise.resolve();
    this.load();
  }

  load() {
    if (!existsSync(this.filePath)) return;
    try {
      const parsed = JSON.parse(readFileSync(this.filePath, "utf8"));
      this.data = {
        version: 1,
        clients: Array.isArray(parsed.clients) ? parsed.clients : [],
        workspaces: parsed.workspaces && typeof parsed.workspaces === "object" ? parsed.workspaces : {},
        revisions: parsed.revisions && typeof parsed.revisions === "object" ? parsed.revisions : {},
        sessions: Array.isArray(parsed.sessions) ? parsed.sessions : [],
      };
      for (const client of this.data.clients) {
        const initial = this.data.workspaces[client.id] || client.workspace || defaultWorkspace();
        this.data.workspaces[client.id] = normalizeWorkspace(initial);
        client.workspace = this.data.workspaces[client.id];
      }
    } catch (error) {
      throw new Error(`Could not read the GroceryPOS data store at ${this.filePath}: ${error.message}`);
    }
  }

  async flush() {
    mkdirSync(dirname(this.filePath), { recursive: true });
    const temporary = `${this.filePath}.${process.pid}.${Date.now()}.tmp`;
    writeFileSync(temporary, JSON.stringify(this.data, null, 2), { mode: 0o600 });
    renameSync(temporary, this.filePath);
  }

  /** Serialize all read/modify/write transactions in this Node process. */
  transaction(callback) {
    const run = this.queue.then(async () => {
      // Some route handlers still work with the live workspace object. Keep a
      // private snapshot so a validation or persistence error cannot leave a
      // partially mutated store in memory without a corresponding disk write.
      const previous = JSON.parse(JSON.stringify(this.data));
      try {
        const result = await callback(this.data);
        await this.flush();
        return result;
      } catch (error) {
        this.data = previous;
        for (const client of this.data.clients) {
          if (this.data.workspaces[client.id]) client.workspace = this.data.workspaces[client.id];
        }
        throw error;
      }
    });
    this.queue = run.catch(() => {});
    return run;
  }

  read(callback) {
    return this.queue.then(() => callback(this.data));
  }

  client(id) {
    return this.data.clients.find((client) => client.id === id) || null;
  }

  workspace(clientId) {
    if (!this.data.workspaces[clientId]) {
      this.data.workspaces[clientId] = defaultWorkspace();
    }
    return this.data.workspaces[clientId];
  }

  revision(clientId) {
    return Number(this.data.revisions[clientId] || 1);
  }

  addClient(client) {
    this.data.clients.push(client);
    this.data.workspaces[client.id] = client.workspace || defaultWorkspace();
    client.workspace = this.data.workspaces[client.id];
    this.data.revisions[client.id] = 1;
  }

  saveWorkspace(clientId, workspace) {
    this.data.workspaces[clientId] = workspace;
    const client = this.client(clientId);
    if (client) client.workspace = workspace;
    this.data.revisions[clientId] = this.revision(clientId) + 1;
    return this.data.revisions[clientId];
  }

  removeSessions(predicate) {
    this.data.sessions = this.data.sessions.filter((session) => !predicate(session));
  }
}
