import { type Editor, wait } from './editor.ts';

export interface Scene {
  file: string;
  /** Where the cursor stands when the recording starts. */
  line: number;
  column: number;
  /** The text of `cal-rules.yaml`; without it the project has none. */
  ruleFile?: string;
  play(editor: Editor): Promise<void>;
}

async function hover(editor: Editor, ms: number) {
  await editor.press('Ctrl+K');
  await editor.press('Ctrl+I');
  await wait(ms);
  await editor.press('Escape');
}

/** A place that is clicked is a row of the harbour's list at that moment: look at the recording after changing a scene or an object. */
export const SCENES: Record<string, Scene> = {
  navigate: {
    file: 'COD50010.cal',
    line: 48,
    column: 20,
    async play(editor) {
      await hover(editor, 2800);
      await editor.press('F12');
      await wait(2200);
    },
  },
  references: {
    file: 'TAB50000.cal',
    line: 15,
    column: 17,
    async play(editor) {
      await wait(1000);
      await editor.press('Shift+F12');
      await wait(2000);
      await editor.click(800, 258); // the formula
      await wait(1500);
      await editor.click(780, 304); // opens TAB50002
      await wait(600);
      await editor.click(800, 327); // the relation
      await wait(1500);
      await editor.click(780, 166); // opens COD50010
      await wait(600);
      await editor.click(800, 189); // the code
      await wait(2200);
    },
  },
  complete: {
    file: 'COD50010.cal',
    line: 41,
    column: 30,
    async play(editor) {
      await editor.press('Enter');
      await editor.type('Boat.st');
      await wait(700);
      await editor.press('Enter');
      await editor.type(' := Boat.st');
      await wait(200);
      await editor.press('Enter');
      await editor.type('::');
      await wait(1300);
      await editor.press('Enter');
      await editor.type(';');
      await wait(1300);
    },
  },
  fix: {
    file: 'COD50010.cal',
    line: 40,
    column: 16,
    async play(editor) {
      await wait(300);
      await editor.press('Backspace');
      await wait(1800);
      await editor.press('Ctrl+.');
      await wait(1500);
      await editor.press('Enter');
      await wait(1500);
    },
  },
  rules: {
    file: 'COD50011.cal',
    line: 29,
    column: 13,
    ruleFile: 'numberRanges:\n  - 50000..59999\n',
    async play(editor) {
      await hover(editor, 2300);
      await editor.press('Ctrl+.');
      await wait(1100);
      await editor.press('Enter');
      await wait(2100);
      await editor.click(400, 100); // Off
      await wait(1800);
    },
  },
};
