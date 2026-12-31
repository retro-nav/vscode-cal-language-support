import * as vscode from 'vscode';
import type { LanguageClient, Location, Position, Range } from 'vscode-languageclient/node';

const positionOf = ({ line, character }: Position) => new vscode.Position(line, character);
export const rangeOf = ({ start, end }: Range) => new vscode.Range(positionOf(start), positionOf(end));

const NOTHING = 'Nothing in this workspace';

/** What a lens leads to: one place is opened, several are listed. */
export async function showPlaces(uri: string, from: Position, places: Location[], whenNone = NOTHING) {
  await vscode.commands.executeCommand(
    'editor.action.goToLocations',
    vscode.Uri.parse(uri),
    positionOf(from),
    places.map((place) => new vscode.Location(vscode.Uri.parse(place.uri), rangeOf(place.range))),
    'goto',
    whenNone,
  );
}

/** The list behind a number of uses, searched when somebody asks for it. */
export async function showUses(client: LanguageClient, uri: string, at: Position, whenNone?: string) {
  const places = await client.sendRequest<Location[] | null>('textDocument/references', {
    textDocument: { uri },
    position: at,
    context: { includeDeclaration: false },
  });
  await showPlaces(uri, at, places ?? [], whenNone);
}

export async function openPlace({ uri, range }: Location) {
  const document = await vscode.workspace.openTextDocument(vscode.Uri.parse(uri));
  await vscode.window.showTextDocument(document, { selection: rangeOf(range) });
}

export const relativePath = (uri: string) => vscode.workspace.asRelativePath(vscode.Uri.parse(uri));
