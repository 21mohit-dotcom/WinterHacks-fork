// In-memory store for local development and tests. Same interface as the
// DynamoDB store. Pass `file` to keep data between restarts.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { dirname } from 'node:path';
import { ConflictError, GoneError } from './store.mjs';

export function createMemoryStore({ file } = {}) {
  let db = { groups: {}, participants: {}, messages: {} };
  if (file && existsSync(file)) {
    db = JSON.parse(readFileSync(file, 'utf8'));
    db.messages ??= {};
  }
  const threadKey = (groupId, giver, recipient) => `${groupId}|${giver}|${recipient}`;
  const save = () => {
    if (!file) return;
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify(db, null, 2));
  };
  const clone = (v) => (v === undefined ? null : structuredClone(v));

  return {
    kind: 'memory',

    async getGroup(groupId) {
      return clone(db.groups[groupId]);
    },

    async createGroup(group) {
      if (db.groups[group.groupId]) throw new ConflictError();
      db.groups[group.groupId] = clone({ ...group, version: 1 });
      db.participants[group.groupId] = {};
      save();
    },

    async listParticipants(groupId) {
      return Object.values(db.participants[groupId] || {}).map(clone);
    },

    async getParticipant(groupId, participantId) {
      return clone(db.participants[groupId]?.[participantId]);
    },

    async putParticipant(participant) {
      db.participants[participant.groupId] ??= {};
      db.participants[participant.groupId][participant.participantId] = clone(participant);
      save();
    },

    async updateParticipant(groupId, participantId, fields) {
      const current = db.participants[groupId]?.[participantId];
      if (!current || current.active !== true) throw new GoneError();
      Object.assign(current, clone(fields));
      save();
    },

    // Use up one round of gift ideas. Returns how many are used, or null if
    // there are none left.
    async claimIdeaRun(groupId, participantId, max) {
      const current = db.participants[groupId]?.[participantId];
      if (!current || current.active !== true || (current.ideaRuns || 0) >= max) return null;
      current.ideaRuns = (current.ideaRuns || 0) + 1;
      save();
      return current.ideaRuns;
    },

    // Anonymous questions between a Santa and the person they drew. One
    // thread per pair, so a changed draw starts a fresh conversation.
    async addMessage(message) {
      (db.messages[threadKey(message.groupId, message.giver, message.recipient)] ??= []).push(clone(message));
      save();
    },

    async listMessages(groupId, giver, recipient) {
      return (db.messages[threadKey(groupId, giver, recipient)] || []).map(clone);
    },

    // Write the group (only if nobody else changed it since we read it)
    // together with any participants, all or nothing.
    async commit({ group, expectedVersion, participants = [] }) {
      const current = db.groups[group.groupId];
      if (!current || current.version !== expectedVersion) throw new ConflictError();
      db.groups[group.groupId] = clone({ ...group, version: expectedVersion + 1 });
      for (const p of participants) {
        db.participants[p.groupId][p.participantId] = clone(p);
      }
      save();
    },
  };
}
