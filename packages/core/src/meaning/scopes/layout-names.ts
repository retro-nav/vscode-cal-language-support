import { type Binding, type Meaning, bound } from '../binding/binding.ts';
import type { CalDocument, Placed } from '../../document/document.ts';
import { type Pieces, type Routine, routineReadOnce } from './pieces.ts';

/** `Fields!Name` and `Parameters!Name` in an expression, and the elements of the layout that name a column or a label. */
const NAME_IN_LAYOUT =
  /(?<![\p{L}\p{N}_])(?<collection>Fields|Parameters)!(?<member>[\p{L}\p{N}_]+)|<(?:DataField>|Field Name=")(?<field>[^<"]*)[<"]|<ReportParameter Name="(?<parameter>[^"]*)"/gu;

/** What a report's layout can name: its columns and labels (OBJ-034). */
export class LayoutNames {
  private readonly fields = new Map<string, Meaning>();
  /** `length`: so much of the parameter's name is the name of the column or label. */
  private readonly parameters = new Map<string, { meaning: Meaning; length: number }>();

  addColumn(name: string, column: Meaning, includesCaption: boolean) {
    this.fields.set(name, column);
    if (includesCaption) {
      this.parameters.set(`${name}Caption`, { meaning: column, length: name.length });
    }
  }

  addLabel(name: string, label: Meaning) {
    this.parameters.set(name, { meaning: label, length: name.length });
  }

  /** A layout is not read as code, and may be larger than everything else: its names are looked for only when somebody asks (OBJ-034). */
  routine(doc: CalDocument, layout: Placed): Routine {
    return routineReadOnce(layout, () => this.read(doc, layout));
  }

  private read(doc: CalDocument, layout: Placed): Pieces {
    const declared: Binding[] = [];
    for (const match of doc.slice(layout).matchAll(NAME_IN_LAYOUT)) {
      const { collection, member, field, parameter } = match.groups ?? {};
      const name = member ?? field ?? parameter;
      const isField = field !== undefined || collection === 'Fields';
      const named = isField ? this.field(name) : this.parameters.get(name);
      // What is not found stays unknown: the platform adds names (OBJ-034).
      if (named) {
        const start = layout.start + match.index + match[0].lastIndexOf(name);
        declared.push({ ...bound(named.meaning, 'global'), start, end: start + named.length });
      }
    }
    return { units: [], declared };
  }

  private field(name: string) {
    const meaning = this.fields.get(name);
    return meaning && { meaning, length: name.length };
  }
}
