import * as vscode from 'vscode';

interface Contributions {
  languages?: { id: string; extensions?: string[] }[];
}

const claimsCal = ({ packageJSON }: vscode.Extension<unknown>) =>
  (packageJSON?.contributes as Contributions | undefined)?.languages?.some((language) =>
    language.extensions?.some((extension) => extension.toLowerCase() === '.cal'),
  );

/** Other extensions that claim `.cal` files: VS Code gives a file to only one of them. */
export const otherOwners = (context: vscode.ExtensionContext) =>
  vscode.extensions.all.filter((extension) => extension.id !== context.extension.id && claimsCal(extension));

/** Once for the same extensions. */
export async function warnAboutOtherOwner(context: vscode.ExtensionContext) {
  const others = otherOwners(context)
    .map((extension) => extension.packageJSON.displayName ?? extension.id)
    .join(', ');
  if (!others || context.globalState.get('otherOwner') === others) {
    return;
  }
  await context.globalState.update('otherOwner', others);
  void vscode.window.showWarningMessage(
    `${others} also claims .cal files. If C/AL features are missing, disable one of the two extensions.`,
  );
}
