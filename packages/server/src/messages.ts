import type { CancellationToken, Connection } from 'vscode-languageserver/node';
import type { CalNews, CalRequests } from './protocol.ts';

type Answer<Name extends keyof CalRequests> = CalRequests[Name]['answer'];

/** Answers what our extension asks beside the language server protocol. */
export function answerExtension<Name extends keyof CalRequests>(
  connection: Connection,
  name: Name,
  answer: (...asked: [...CalRequests[Name]['asks'], CancellationToken]) => Answer<Name> | Promise<Answer<Name>>,
) {
  connection.onRequest(name, (...asked: Parameters<typeof answer>): unknown => answer(...asked));
}

export function tellExtension<Name extends keyof CalNews>(connection: Connection, name: Name, news: CalNews[Name]) {
  void connection.sendNotification(name, news);
}
