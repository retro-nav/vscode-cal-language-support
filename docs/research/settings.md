# When developers go to the settings

Read on 2026-12-30, before the settings page and the command *Project Settings* got their final form. None of the sources is about C/AL.

## What the sources say

| Finding | Source | What we do |
| --- | --- | --- |
| Tools for static analysis are configured at the start of a project (56 %), monthly (20 %), weekly (8 %) or never (16 %). Survey of 56 developers | [Vassallo and others, 2020](https://repository.tudelft.nl/file/File_7bd64b3e-9b27-4065-ac73-a3575ae0d17e) | good defaults; one command creates the file with every rule, and nobody has to come back |
| 78 % use the same configuration in editor, review and build | the same | one file for the editor and `cal-check` |
| Going through a list of rules takes too long, so people keep the standard | the same | families; the severity of each rule is seen in the list |
| In old code they switch off what is about code of others | the same | own numbers, the baseline; the question before the file is created names it |
| Settings that cannot be shared in a team were a complaint of 9 of 20 developers, customizing mattered to 17. Read in a transcript of the slides, not in the paper | [Johnson and others, 2013](https://www.slideshare.net/slideshow/why-dont-software-developers-use-static-analysis-tools-to-find-bugs/58368571) | the file stands in the project and is committed |
| A common complaint: no way to hide one finding for now | the same | the light bulb leads to the rule; `// cal-ignore-rule` hides it in the code (F-RUL-11) |
| A rule was switched off in VS Code and still reported, because the settings of the project counted | [forum of SonarSource](https://community.sonarsource.com/t/vscode-sonarlint-plugin-cannot-disable-rule-locally-if-a-project-binding-exists-in-settings/56578) | who changes a setting that `cal-rules.json` has too changes the file with it, and is told so |
| Settings of VS Code count only without a file of the project, and never on the command line | [Prettier](https://marketplace.visualstudio.com/items/esbenp.prettier-vscode) | the same order, and each setting says so |
| No settings page of one's own; short descriptions; links between settings | [guidelines of VS Code](https://code.visualstudio.com/api/ux-guidelines/settings) | the page of VS Code, and its lists |
| Groups and order have to be given, or the page is sorted by name | [VS Code](https://code.visualstudio.com/api/references/contribution-points#contributes.configuration) | three groups, the most needed first |

## When somebody comes, and where to

| Moment | Way |
| --- | --- |
| The project is set up: which folder, whose numbers, which code page | *Project Settings*, or the group *Project* of the settings page |
| Letters look wrong | the warning of the editor; *Encoding* is the first setting |
| A finding is not wanted | the light bulb on it |
| There is too much, or too little, between the lines of code | the group *In the Code* |
| A setting of the project is changed on the settings page | it goes into the file too, and the message names the file |

This table is our own conclusion. It has not been tried with developers who did not build the extension.
