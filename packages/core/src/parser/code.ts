import { SyntaxKind } from '../syntax/kinds.ts';
import { StatementParser } from './statements.ts';

/** So many declarations at most are read again behind an edit before the whole section is. */
const MAX_REREAD_DECLARATIONS = 50;

/** Declarations and the CODE section: chapter 06 of the specification. */
export class CodeParser extends StatementParser {
  varSection() {
    this.open(SyntaxKind.VarSection);
    if (this.kind === SyntaxKind.Var) {
      this.bump();
    } else {
      this.missing();
    }
    while (!this.atVarSectionEnd()) {
      if (this.kind === SyntaxKind.Semicolon) {
        this.bump(); // DCL-005
      } else if (this.startsVariable()) {
        this.variable();
      } else {
        this.skipVariable();
      }
    }
    this.close();
  }
  private atVarSectionEnd(): boolean {
    return this.kind === SyntaxKind.Begin || this.kind === SyntaxKind.End || this.atBodyEnd() || this.atStatement();
  }
  private startsVariable(): boolean {
    return this.atName() || (this.kind >= SyntaxKind.And && this.peek() === SyntaxKind.At);
  }
  /** Statements in a VAR section: their BEGIN is missing. */
  private atStatement(): boolean {
    switch (this.kind) {
      case SyntaxKind.If:
      case SyntaxKind.Case:
      case SyntaxKind.For:
      case SyntaxKind.ForEach:
      case SyntaxKind.While:
      case SyntaxKind.With:
      case SyntaxKind.Repeat:
      case SyntaxKind.Exit:
        return this.peek() !== SyntaxKind.At;
      case SyntaxKind.Ident:
      case SyntaxKind.QuotedIdent: {
        const next = this.peek();
        return (
          next === SyntaxKind.Assign ||
          next === SyntaxKind.LParen ||
          next === SyntaxKind.Dot ||
          next === SyntaxKind.LBracket
        );
      }
      default:
        return false;
    }
  }
  private skipVariable() {
    this.reportUnexpected();
    this.open(SyntaxKind.NotUnderstood);
    do {
      this.bump();
    } while (
      this.kind !== SyntaxKind.Semicolon &&
      this.kind !== SyntaxKind.Begin &&
      !this.atBodyEnd() &&
      !this.startsLine()
    );
    if (this.kind === SyntaxKind.Semicolon) {
      this.bump();
    }
    this.close();
  }
  private variable() {
    this.open(SyntaxKind.VarDecl);
    this.bump();
    this.declarationNumber();
    this.typeBehindColon();
    this.endDeclaration();
    this.close();
  }
  private endDeclaration() {
    if (
      this.kind === SyntaxKind.EOF ||
      (this.kind !== SyntaxKind.Semicolon && (this.startsLine() || this.atBodyEnd()))
    ) {
      this.reportMissing(';');
      return;
    }
    if (this.kind !== SyntaxKind.Semicolon) {
      this.skipUntil(() => this.kind === SyntaxKind.Semicolon || this.startsLine() || this.atBodyEnd());
    }
    if (this.kind === SyntaxKind.Semicolon) {
      this.bump();
    }
  }
  private declarationNumber() {
    if (this.kind !== SyntaxKind.At) {
      return;
    }
    this.open(SyntaxKind.DeclarationNumber);
    this.bump();
    if (this.kind === SyntaxKind.Minus) {
      this.bump(); // FMT-052
    }
    this.expect(SyntaxKind.Integer, 'number');
    this.close();
  }

  private typeBehindColon() {
    if (this.expect(SyntaxKind.Colon, ':')) {
      this.type();
    }
  }
  private type() {
    if (this.isWord('TEXTCONST')) {
      this.textConst();
      return;
    }
    this.open(SyntaxKind.Type);
    if (this.kind === SyntaxKind.Array) {
      this.arrayDimensions();
    }
    if (this.kind === SyntaxKind.Temporary) {
      this.bump();
    }
    if (this.kind === SyntaxKind.String) {
      this.bump(); // the values of an option (TYP-015)
    } else if (this.kind === SyntaxKind.Ident) {
      this.namedType();
    } else {
      this.reportMissing('type');
    }
    this.close();
  }
  private arrayDimensions() {
    this.bump();
    if (this.expect(SyntaxKind.LBracket, '[')) {
      this.expressionList(SyntaxKind.RBracket);
      this.expect(SyntaxKind.RBracket, ']');
    }
    this.expect(SyntaxKind.Of, 'OF');
  }
  /** `Integer`, `Code[20]`, `Record 18` or `DotNet "…" RUNONCLIENT`. */
  private namedType() {
    this.bump();
    if (this.kind === SyntaxKind.LBracket) {
      this.bump();
      this.expect(SyntaxKind.Integer, 'length');
      this.expect(SyntaxKind.RBracket, ']');
    } else if (this.kind === SyntaxKind.Integer || this.kind === SyntaxKind.QuotedIdent) {
      this.bump();
    }
    while (this.kind === SyntaxKind.Ident && !this.startsLine()) {
      this.typeModifier();
    }
  }
  /** TYP-019 */
  private typeModifier() {
    this.open(SyntaxKind.Modifier);
    this.bump();
    if (this.kind === SyntaxKind.LParen) {
      this.bump();
      this.expectName();
      this.expect(SyntaxKind.RParen, ')');
    }
    this.close();
  }
  /** DCL-013: fragments with or without a comma. */
  private textConst() {
    this.open(SyntaxKind.TextConst);
    this.bump();
    this.extendText();
    while (this.kind === SyntaxKind.String || this.kind === SyntaxKind.Comma) {
      this.bump();
      this.extendText();
    }
    this.close();
  }

  private parameters() {
    this.open(SyntaxKind.Parameters);
    if (this.expect(SyntaxKind.LParen, '(')) {
      let goesOn = true;
      while (goesOn && !this.atParametersEnd()) {
        const start = this.tokenStart;
        this.parameter();
        goesOn = this.endParameter(start);
      }
      this.expect(SyntaxKind.RParen, ')');
    }
    this.close();
  }
  private atParametersEnd(): boolean {
    return (
      this.kind === SyntaxKind.RParen ||
      this.atBodyEnd() ||
      this.kind === SyntaxKind.Begin ||
      this.kind === SyntaxKind.Colon
    );
  }
  private parameter() {
    this.open(SyntaxKind.Parameter);
    if (this.kind === SyntaxKind.Var) {
      this.bump();
    }
    this.expectName();
    this.declarationNumber();
    this.typeBehindColon();
    this.close();
  }
  /** What stands behind the parameter that began at `start`. False when no other can follow. */
  private endParameter(start: number): boolean {
    if (this.kind === SyntaxKind.RParen) {
      return false;
    }
    if (this.kind !== SyntaxKind.Semicolon) {
      const startsNext = this.kind === SyntaxKind.Var && this.tokenStart !== start;
      if (startsNext) {
        return true;
      }
      this.skipUntil(
        () =>
          this.kind === SyntaxKind.Semicolon ||
          this.kind === SyntaxKind.RParen ||
          this.startsLine() ||
          this.atBodyEnd(),
      );
    }
    if (this.kind === SyntaxKind.Semicolon) {
      this.bump();
      return true;
    }
    return false;
  }

  private attribute() {
    this.open(SyntaxKind.Attribute);
    this.bump();
    this.expectName();
    if (this.kind === SyntaxKind.LParen) {
      this.bump();
      while (!this.atAttributeEnd()) {
        this.attributeArgument();
      }
      this.expect(SyntaxKind.RParen, ')');
    }
    this.expect(SyntaxKind.RBracket, ']');
    this.close();
  }
  private atAttributeEnd(): boolean {
    return this.kind === SyntaxKind.RParen || this.kind === SyntaxKind.RBracket || this.atBodyEnd();
  }
  private attributeArgument() {
    this.open(SyntaxKind.AttributeArgument);
    if (this.kind === SyntaxKind.Comma) {
      this.missing(); // DCL-030: arguments can be empty, and their position counts
    }
    while (this.kind !== SyntaxKind.Comma && !this.atAttributeEnd()) {
      this.bump();
    }
    this.close();
    if (this.kind === SyntaxKind.Comma) {
      this.bump();
    }
  }

  /** A function with its attributes, or an event handler. */
  protected function() {
    this.open(this.kind === SyntaxKind.Event ? SyntaxKind.EventHandler : SyntaxKind.Function);
    while (this.kind === SyntaxKind.LBracket) {
      this.attribute();
    }
    if (this.kind === SyntaxKind.Event) {
      this.eventName();
    } else if (!this.functionName()) {
      this.close();
      return;
    }
    this.parameters();
    if (this.kind === SyntaxKind.Colon || this.atName() || this.kind === SyntaxKind.At) {
      this.returnValue();
    }
    this.expect(SyntaxKind.Semicolon, ';');
    this.localsAndBody();
    this.close();
  }
  private eventName() {
    this.bump();
    this.expectName();
    this.declarationNumber();
    this.expect(SyntaxKind.ColonColon, '::');
    this.expectName();
    this.declarationNumber();
  }
  /** False when there is no function. */
  private functionName(): boolean {
    if (this.kind === SyntaxKind.Local) {
      this.bump();
    }
    if (!this.expect(SyntaxKind.Procedure, 'PROCEDURE')) {
      return false;
    }
    this.expectName();
    this.declarationNumber(); // DCL-024: the number can be missing
    return true;
  }
  /** DCL-021 */
  private returnValue() {
    this.open(SyntaxKind.ReturnValue);
    if (this.atName()) {
      this.bump();
    }
    this.declarationNumber();
    this.typeBehindColon();
    this.close();
  }

  /** `VAR … BEGIN … END;`, the common part of functions and triggers. */
  protected localsAndBody() {
    this.elseBelongsToCase = false;
    this.locals();
    if (this.kind === SyntaxKind.Begin && !this.atDocumentation()) {
      this.block();
      this.expect(SyntaxKind.Semicolon, ';');
      return;
    }
    this.reportMissing('BEGIN');
    if (this.atBodyEnd() || this.kind === SyntaxKind.Begin) {
      return;
    }
    this.open(SyntaxKind.Block); // the statements are there all the same
    this.statements();
    this.expect(SyntaxKind.End, 'END');
    this.close();
    this.expect(SyntaxKind.Semicolon, ';');
  }
  private locals() {
    if (this.kind === SyntaxKind.Var) {
      if (this.declarationsOnly) {
        this.passOverLocals();
      } else {
        this.varSection();
      }
    } else if (this.atName() && this.peek() === SyntaxKind.At) {
      this.report('missing-token', this.pos, 0, 'VAR');
      this.varSection();
    }
  }
  private passOverLocals() {
    while (this.kind !== SyntaxKind.Begin && !this.atBodyEnd()) {
      this.scan();
    }
    this.raw();
  }

  /** The inside of a CODE section (FMT-050). */
  protected codeSection() {
    this.start();
    let isDocumented = false;
    while (!this.atSectionEnd()) {
      isDocumented = this.declaration() || isDocumented;
    }
    if (!isDocumented && this.kind !== SyntaxKind.EOF) {
      this.missing();
    }
  }
  private atSectionEnd(): boolean {
    return this.kind === SyntaxKind.EOF || (this.kind === SyntaxKind.RBrace && this.closesSection());
  }
  /** One part of a CODE section. True for the documentation, which is the last. */
  private declaration(): boolean {
    if (this.kind === SyntaxKind.Var) {
      this.varSection();
    } else if (this.atDocumentation()) {
      this.documentation();
      return true;
    } else if (this.atDeclaration()) {
      this.function();
    } else {
      this.skipUntil(() => this.kind === SyntaxKind.Var || this.atBodyEnd());
    }
    return false;
  }
  /**
   * Reads parts of a CODE section until `isKnown` says that the text goes on as before. False when that does not happen soon.
   */
  protected declarationsUntil(isKnown: (at: number) => boolean): boolean {
    this.start();
    for (let count = 0; count < MAX_REREAD_DECLARATIONS && !this.atSectionEnd(); count++) {
      if (!this.behindUnclosedComment && isKnown(this.tokenStart) && this.atDeclaration()) {
        this.flush();
        return true;
      }
      if (this.declaration()) {
        return false;
      }
    }
    return false;
  }
  /** Reads one of them again; an empty gap when an edit has made it something else. */
  protected documentationOrFunction(isFunction: boolean) {
    const isDocumentation = this.atDocumentation();
    if (isDocumentation && !isFunction) {
      this.documentation();
    } else if (isFunction && !isDocumentation && this.atDeclaration()) {
      this.function();
    } else {
      this.open(SyntaxKind.NotUnderstood);
      this.close();
    }
  }
  private documentation() {
    this.open(SyntaxKind.DocumentationTrigger);
    this.bump(); // BEGIN
    this.bump(); // END
    this.bump(); // .
    this.close();
  }
}
