// DynamoDB store. Single table:
//   pk = GROUP#<groupId>  sk = META            -> group settings, rules, the draw
//   pk = GROUP#<groupId>  sk = P#<participant> -> one item per person
//   pk = GROUP#<groupId>  sk = MSG#<giver>#<recipient>#<time>#<id>
//                                              -> anonymous questions, per pair
// The AWS SDK v3 ships with the Lambda Node.js runtime, so nothing to bundle.
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import {
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  QueryCommand,
  TransactWriteCommand,
  UpdateCommand,
} from '@aws-sdk/lib-dynamodb';
import { ConflictError, GoneError } from './store.mjs';

export function createDynamoStore(tableName) {
  const doc = DynamoDBDocumentClient.from(new DynamoDBClient({}), {
    marshallOptions: { removeUndefinedValues: true },
  });

  const groupKey = (groupId) => ({ pk: `GROUP#${groupId}`, sk: 'META' });
  const personKey = (groupId, participantId) => ({ pk: `GROUP#${groupId}`, sk: `P#${participantId}` });
  const strip = (item) => {
    if (!item) return null;
    const { pk, sk, ...rest } = item;
    return rest;
  };

  return {
    kind: 'dynamodb',

    async getGroup(groupId) {
      const res = await doc.send(new GetCommand({ TableName: tableName, Key: groupKey(groupId), ConsistentRead: true }));
      return strip(res.Item);
    },

    async createGroup(group) {
      try {
        await doc.send(
          new PutCommand({
            TableName: tableName,
            Item: { ...groupKey(group.groupId), ...group, version: 1 },
            ConditionExpression: 'attribute_not_exists(pk)',
          }),
        );
      } catch (err) {
        if (err.name === 'ConditionalCheckFailedException') throw new ConflictError();
        throw err;
      }
    },

    async listParticipants(groupId) {
      const items = [];
      let ExclusiveStartKey;
      do {
        const res = await doc.send(
          new QueryCommand({
            TableName: tableName,
            KeyConditionExpression: 'pk = :pk AND begins_with(sk, :p)',
            ExpressionAttributeValues: { ':pk': `GROUP#${groupId}`, ':p': 'P#' },
            ConsistentRead: true,
            ExclusiveStartKey,
          }),
        );
        items.push(...res.Items.map(strip));
        ExclusiveStartKey = res.LastEvaluatedKey;
      } while (ExclusiveStartKey);
      return items;
    },

    async getParticipant(groupId, participantId) {
      const res = await doc.send(
        new GetCommand({ TableName: tableName, Key: personKey(groupId, participantId), ConsistentRead: true }),
      );
      return strip(res.Item);
    },

    async putParticipant(participant) {
      await doc.send(
        new PutCommand({
          TableName: tableName,
          Item: { ...personKey(participant.groupId, participant.participantId), ...participant },
        }),
      );
    },

    // Change a few fields of someone still in the group. The condition stops
    // a wishlist save from bringing back a person the organizer just removed.
    async updateParticipant(groupId, participantId, fields) {
      const names = Object.keys(fields);
      try {
        await doc.send(
          new UpdateCommand({
            TableName: tableName,
            Key: personKey(groupId, participantId),
            UpdateExpression: `SET ${names.map((_, i) => `#f${i} = :v${i}`).join(', ')}`,
            ConditionExpression: '#active = :true',
            ExpressionAttributeNames: {
              '#active': 'active',
              ...Object.fromEntries(names.map((n, i) => [`#f${i}`, n])),
            },
            ExpressionAttributeValues: {
              ':true': true,
              ...Object.fromEntries(names.map((n, i) => [`:v${i}`, fields[n]])),
            },
          }),
        );
      } catch (err) {
        if (err.name === 'ConditionalCheckFailedException') throw new GoneError();
        throw err;
      }
    },

    // Use up one round of gift ideas. The check and the count are one atomic
    // write. Returns how many are used, or null if there are none left.
    async claimIdeaRun(groupId, participantId, max) {
      try {
        const res = await doc.send(
          new UpdateCommand({
            TableName: tableName,
            Key: personKey(groupId, participantId),
            UpdateExpression: 'SET #runs = if_not_exists(#runs, :zero) + :one',
            ConditionExpression: '#active = :true AND (attribute_not_exists(#runs) OR #runs < :max)',
            ExpressionAttributeNames: { '#runs': 'ideaRuns', '#active': 'active' },
            ExpressionAttributeValues: { ':zero': 0, ':one': 1, ':max': max, ':true': true },
            ReturnValues: 'UPDATED_NEW',
          }),
        );
        return res.Attributes.ideaRuns;
      } catch (err) {
        if (err.name === 'ConditionalCheckFailedException') return null;
        throw err;
      }
    },

    async addMessage(message) {
      const at = String(message.at).padStart(15, '0');
      await doc.send(
        new PutCommand({
          TableName: tableName,
          Item: {
            pk: `GROUP#${message.groupId}`,
            sk: `MSG#${message.giver}#${message.recipient}#${at}#${message.id}`,
            ...message,
          },
        }),
      );
    },

    async listMessages(groupId, giver, recipient) {
      const items = [];
      let ExclusiveStartKey;
      do {
        const res = await doc.send(
          new QueryCommand({
            TableName: tableName,
            KeyConditionExpression: 'pk = :pk AND begins_with(sk, :p)',
            ExpressionAttributeValues: { ':pk': `GROUP#${groupId}`, ':p': `MSG#${giver}#${recipient}#` },
            ConsistentRead: true,
            ExclusiveStartKey,
          }),
        );
        items.push(...res.Items.map(strip));
        ExclusiveStartKey = res.LastEvaluatedKey;
      } while (ExclusiveStartKey);
      return items;
    },

    // Optimistic locking on the group's version number, in one transaction
    // with the participant writes, so a draw and a dropout can never collide.
    async commit({ group, expectedVersion, participants = [] }) {
      const items = [
        {
          Put: {
            TableName: tableName,
            Item: { ...groupKey(group.groupId), ...group, version: expectedVersion + 1 },
            ConditionExpression: '#v = :v',
            ExpressionAttributeNames: { '#v': 'version' },
            ExpressionAttributeValues: { ':v': expectedVersion },
          },
        },
        ...participants.map((p) => ({
          Put: { TableName: tableName, Item: { ...personKey(p.groupId, p.participantId), ...p } },
        })),
      ];
      try {
        await doc.send(new TransactWriteCommand({ TransactItems: items }));
      } catch (err) {
        if (err.name === 'TransactionCanceledException' || err.name === 'ConditionalCheckFailedException') {
          throw new ConflictError();
        }
        throw err;
      }
    },
  };
}
