# C/AL Language for Dynamics NAV

Reads C/AL objects exported from Dynamics NAV 2018 (and from NAV 2013 to Business Central 14) in VS Code.

**Early version.** It works on one file at a time and does not change your code.

- **Colours** that know where they are: `{ }` is a comment inside code and structure outside it, and a caption *Begin-Total* is not a keyword.
- **Outline and breadcrumbs**: fields, keys, controls, actions, data items and elements as a tree, with their triggers and all functions.
- **Folding and smart selection** for objects, sections, entries, functions, blocks, comments and `//#region`.
- **Syntax errors as you type**, one for each mistake:

  ```
  IF Customer.GET(No) THEN
    Found := TRUE;      ← Remove the ';': it ends the IF, so this ELSE has nothing to belong to.
  ELSE
    Found := FALSE;
  ```

- **Encodings**: warns when a file is opened in the wrong code page, before saving can damage the captions.

`.cal` files open as C/AL. A `.txt` or `.nav` file does when its first line is an object header, such as `OBJECT Table 18 Customer`. Upper and lower case make no difference: `.CAL`, `.TXT` and `.NAV` work the same.

If something does not work, run **C/AL: Report a Problem**. It collects versions and settings, never source code. Nothing is ever sent by the extension.

Free and open source under [AGPL 3.0 or later](https://www.gnu.org/licenses/agpl-3.0.html); the C/AL you edit stays yours. Not affiliated with Microsoft.
