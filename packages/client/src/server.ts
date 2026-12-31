import type { CalNews, CalRequests } from '@cal/server/protocol';
import type { Disposable, LanguageClient } from 'vscode-languageclient/node';

/** Asks our server something beside the language server protocol. */
export const ask = <Name extends keyof CalRequests>(
  client: LanguageClient,
  name: Name,
  ...asks: CalRequests[Name]['asks']
): Promise<CalRequests[Name]['answer']> => {
  const [params] = asks;
  return params ? client.sendRequest(name, params) : client.sendRequest(name);
};

export const onNews = <Name extends keyof CalNews>(
  client: LanguageClient,
  name: Name,
  take: (news: CalNews[Name]) => void,
): Disposable => client.onNotification(name, take);
