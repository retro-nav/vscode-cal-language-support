import { K } from './kinds.ts';
import { StatementParser } from './statements.ts';

/** So many declarations at most are read again behind an edit before the whole section is. */
const MAX_REREAD_DECLARATIONS = 50;

/** Declarations and the CODE section: chapter 06 of the specification. */
export class CodeParser extends StatementParser {
  varSection() {
    this.open(K.VarSection);
    if (this.t === K.Var) {
      this.bump();
    } else {
      this.missing();
    }
    while (!this.atVarSectionEnd()) {
      if (this.t === K.Semicolon) {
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
    return this.t === K.Begin || this.t === K.End || this.atBodyEnd() || this.atStatement();
  }
  private startsVariable(): boolean {
    return this.atName() || (this.t >= K.And && this.peek() === K.At);
  }
  /** Statements in a VAR section: their BEGIN is missing. */
  private atStatement(): boolean {
    switch (this.t) {
      case K.If:
      case K.Case:
      case K.For:
      case K.ForEach:
      case K.While:
      case K.With:
      case K.Repeat:
      case K.Exit:
        return this.peek() !== K.At;
      case K.Ident:
      case K.QuotedIdent: {
        const next = this.peek();
        return next === K.Assign || next === K.LParen || next === K.Dot || next === K.LBracket;
      }
      default:
        return false;
    }
  }
  private skipVariable() {
    this.reportUnexpected();
    this.open(K.NotUnderstood);
    do {
      this.bump();
    } while (this.t !== K.Semicolon && this.t !== K.Begin && !this.atBodyEnd() && !this.startsLine());
    if (this.t === K.Semicolon) {
      this.bump();
    }
    this.close();
  }
  private variable() {
    this.open(K.VarDecl);
    this.bump();
    this.declarationNumber();
    this.typeBehindColon();
    this.endDeclaration();
    this.close();
  }
  private endDeclaration() {
    if (this.t === K.EOF || (this.t !== K.Semicolon && (this.startsLine() || this.atBodyEnd()))) {
      this.reportMissing(';');
      return;
    }
    if (this.t !== K.Semicolon) {
      this.skipUntil(() => this.t === K.Semicolon || this.startsLine() || this.atBodyEnd());
    }
    if (this.t === K.Semicolon) {
      this.bump();
    }
  }
  private declarationNumber() {
    if (this.t !== K.At) {
      return;
    }
    this.open(K.DeclarationNumber);
    this.bump();
    if (this.t === K.Minus) {
      this.bump(); // FMT-052
    }
    this.expect(K.Integer, 'number');
    this.close();
  }

  private typeBehindColon() {
    if (this.expect(K.Colon, ':')) {
      this.type();
    }
  }
  private type() {
    if (this.isWord('TEXTCONST')) {
      this.textConst();
      return;
    }
    this.open(K.Type);
    if (this.t === K.Array) {
      this.arrayDimensions();
    }
    if (this.t === K.Temporary) {
      this.bump();
    }
    if (this.t === K.String) {
      this.bump(); // the values of an option (TYP-015)
    } else if (this.t === K.Ident) {
      this.namedType();
    } else {
      this.reportMissing('type');
    }
    this.close();
  }
  private arrayDimensions() {
    this.bump();
    if (this.expect(K.LBracket, '[')) {
      this.expressionList(K.RBracket);
      this.expect(K.RBracket, ']');
    }
    this.expect(K.Of, 'OF');
  }
  /** `Integer`, `Code[20]`, `Record 18` or `DotNet "…" RUNONCLIENT`. */
  private namedType() {
    this.bump();
    if (this.t === K.LBracket) {
      this.bump();
      this.expect(K.Integer, 'length');
      this.expect(K.RBracket, ']');
    } else if (this.t === K.Integer || this.t === K.QuotedIdent) {
      this.bump();
    }
    while (this.t === K.Ident && !this.startsLine()) {
      this.typeModifier();
    }
  }
  /** TYP-019 */
  private typeModifier() {
    this.open(K.Modifier);
    this.bump();
    if (this.t === K.LParen) {
      this.bump();
      this.expectName();
      this.expect(K.RParen, ')');
    }
    this.close();
  }
  /** DCL-013: fragments with or without a comma. */
  private textConst() {
    this.open(K.TextConst);
    this.bump();
    this.extendText();
    while (this.t === K.String || this.t === K.Comma) {
      this.bump();
      this.extendText();
    }
    this.close();
  }

  private parameters() {
    this.open(K.Parameters);
    if (this.expect(K.LParen, '(')) {
      let goesOn = true;
      while (goesOn && !this.atParametersEnd()) {
        const start = this.ts;
        this.parameter();
        goesOn = this.endParameter(start);
      }
      this.expect(K.RParen, ')');
    }
    this.close();
  }
  private atParametersEnd(): boolean {
    return this.t === K.RParen || this.atBodyEnd() || this.t === K.Begin || this.t === K.Colon;
  }
  private parameter() {
    this.open(K.Parameter);
    if (this.t === K.Var) {
      this.bump();
    }
    this.expectName();
    this.declarationNumber();
    this.typeBehindColon();
    this.close();
  }
  /** What stands behind the parameter that began at `start`. False when no other can follow. */
  private endParameter(start: number): boolean {
    if (this.t === K.RParen) {
      return false;
    }
    if (this.t !== K.Semicolon) {
      const startsNext = this.t === K.Var && this.ts !== start;
      if (startsNext) {
        return true;
      }
      this.skipUntil(() => this.t === K.Semicolon || this.t === K.RParen || this.startsLine() || this.atBodyEnd());
    }
    if (this.t === K.Semicolon) {
      this.bump();
      return true;
    }
    return false;
  }

  private attribute() {
    this.open(K.Attribute);
    this.bump();
    this.expectName();
    if (this.t === K.LParen) {
      this.bump();
      while (!this.atAttributeEnd()) {
        this.attributeArgument();
      }
      this.expect(K.RParen, ')');
    }
    this.expect(K.RBracket, ']');
    this.close();
  }
  private atAttributeEnd(): boolean {
    return this.t === K.RParen || this.t === K.RBracket || this.atBodyEnd();
  }
  private attributeArgument() {
    this.open(K.AttributeArgument);
    if (this.t === K.Comma) {
      this.missing(); // DCL-030: arguments can be empty, and their position counts
    }
    while (this.t !== K.Comma && !this.atAttributeEnd()) {
      this.bump();
    }
    this.close();
    if (this.t === K.Comma) {
      this.bump();
    }
  }

  /** A function with its attributes, or an event handler. */
  protected function() {
    this.open(this.t === K.Event ? K.EventHandler : K.Function);
    while (this.t === K.LBracket) {
      this.attribute();
    }
    if (this.t === K.Event) {
      this.eventName();
    } else if (!this.functionName()) {
      this.close();
      return;
    }
    this.parameters();
    if (this.t === K.Colon || this.atName() || this.t === K.At) {
      this.returnValue();
    }
    this.expect(K.Semicolon, ';');
    this.localsAndBody();
    this.close();
  }
  private eventName() {
    this.bump();
    this.expectName();
    this.declarationNumber();
    this.expect(K.ColonColon, '::');
    this.expectName();
    this.declarationNumber();
  }
  /** False when there is no function. */
  private functionName(): boolean {
    if (this.t === K.Local) {
      this.bump();
    }
    if (!this.expect(K.Procedure, 'PROCEDURE')) {
      return false;
    }
    this.expectName();
    this.declarationNumber(); // DCL-024: the number can be missing
    return true;
  }
  /** DCL-021 */
  private returnValue() {
    this.open(K.ReturnValue);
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
    if (this.t === K.Begin && !this.atDocumentation()) {
      this.block();
      this.expect(K.Semicolon, ';');
      return;
    }
    this.reportMissing('BEGIN');
    if (this.atBodyEnd() || this.t === K.Begin) {
      return;
    }
    this.open(K.Block); // the statements are there all the same
    this.statements();
    this.expect(K.End, 'END');
    this.close();
    this.expect(K.Semicolon, ';');
  }
  private locals() {
    if (this.t === K.Var) {
      if (this.declarationsOnly) {
        this.passOverLocals();
      } else {
        this.varSection();
      }
    } else if (this.atName() && this.peek() === K.At) {
      this.report('missing-token', this.pos, 0, 'VAR');
      this.varSection();
    }
  }
  private passOverLocals() {
    while (this.t !== K.Begin && !this.atBodyEnd()) {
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
    if (!isDocumented && this.t !== K.EOF) {
      this.missing();
    }
  }
  private atSectionEnd(): boolean {
    return this.t === K.EOF || (this.t === K.RBrace && this.closesSection());
  }
  /** One part of a CODE section. True for the documentation, which is the last. */
  private declaration(): boolean {
    if (this.t === K.Var) {
      this.varSection();
    } else if (this.atDocumentation()) {
      this.documentation();
      return true;
    } else if (this.atDeclaration()) {
      this.function();
    } else {
      this.skipUntil(() => this.t === K.Var || this.atBodyEnd());
    }
    return false;
  }
  /**
   * Reads parts of a CODE section until `isKnown` says that the text goes on as before. False when that does not happen soon.
   */
  protected declarationsUntil(isKnown: (at: number) => boolean): boolean {
    this.start();
    for (let count = 0; count < MAX_REREAD_DECLARATIONS && !this.atSectionEnd(); count++) {
      if (!this.behindUnclosedComment && isKnown(this.ts) && this.atDeclaration()) {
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
      this.open(K.NotUnderstood);
      this.close();
    }
  }
  private documentation() {
    this.open(K.DocumentationTrigger);
    this.bump(); // BEGIN
    this.bump(); // END
    this.bump(); // .
    this.close();
  }
}
