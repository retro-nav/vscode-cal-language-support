import * as vscode from 'vscode';

/** Positions, ranges and places as the server sends them. */
export interface PlainPosition {
  line: number;
  character: number;
}
export interface PlainRange {
  start: PlainPosition;
  end: PlainPosition;
}
export interface Place {
  uri: string;
  range: PlainRange;
}

const positionOf = ({ line, character }: PlainPosition) => new vscode.Position(line, character);
const rangeOf = ({ start, end }: PlainRange) => new vscode.Range(positionOf(start), positionOf(end));

/** What a lens leads to: one place is opened, several are listed. */
export async function showPlaces(uri: string, from: PlainPosition, places: Place[]) {
  await vscode.commands.executeCommand(
    'editor.action.goToLocations',
    vscode.Uri.parse(uri),
    positionOf(from),
    places.map((place) => new vscode.Location(vscode.Uri.parse(place.uri), rangeOf(place.range))),
    'goto',
    'Nothing in this workspace',
  );
}

export async function openPlace({ uri, range }: Place) {
  const document = await vscode.workspace.openTextDocument(vscode.Uri.parse(uri));
  await vscode.window.showTextDocument(document, { selection: rangeOf(range) });
}

export const relativePath = (uri: string) => vscode.workspace.asRelativePath(vscode.Uri.parse(uri));
