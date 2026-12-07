// Safe recursive-descent math expression parser & evaluator (zero eval)

type TokenType = 'number' | 'ident' | 'op' | 'lparen' | 'rparen' | 'comma' | 'eof';

interface Token {
  type: TokenType;
  value: string;
}

type AstNode =
  | { kind: 'number'; value: number }
  | { kind: 'var'; name: string }
  | { kind: 'unary'; op: '+' | '-'; arg: AstNode }
  | { kind: 'binary'; op: '+' | '-' | '*' | '/' | '^'; left: AstNode; right: AstNode }
  | { kind: 'call'; name: string; args: AstNode[] };

const CONSTANTS: Record<string, number> = {
  pi: Math.PI,
  PI: Math.PI,
  e: Math.E,
  E: Math.E,
};

const FUNCTIONS: Record<string, (...args: number[]) => number> = {
  sin: (x) => Math.sin(x),
  cos: (x) => Math.cos(x),
  tan: (x) => Math.tan(x),
  asin: (x) => Math.asin(Math.max(-1, Math.min(1, x))),
  acos: (x) => Math.acos(Math.max(-1, Math.min(1, x))),
  atan: (x) => Math.atan(x),
  abs: (x) => Math.abs(x),
  sqrt: (x) => Math.sqrt(Math.max(0, x)),
  exp: (x) => Math.exp(x),
  log: (x) => Math.log(Math.max(1e-12, x)),
  ln: (x) => Math.log(Math.max(1e-12, x)),
  sign: (x) => Math.sign(x),
  floor: (x) => Math.floor(x),
  ceil: (x) => Math.ceil(x),
  square: (x) => (Math.sin(x) >= 0 ? 1 : -1),
  saw: (x) => 2 * (x / (2 * Math.PI) - Math.floor(0.5 + x / (2 * Math.PI))),
  tri: (x) => (2 / Math.PI) * Math.asin(Math.sin(x)),
  sinc: (x) => (Math.abs(x) < 1e-8 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x)),
  max: (...a) => Math.max(...a),
  min: (...a) => Math.min(...a),
};

function tokenize(expr: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  const s = expr.trim();

  while (i < s.length) {
    const ch = s[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (/[0-9.]/.test(ch)) {
      let numStr = '';
      while (i < s.length && /[0-9.]/.test(s[i])) {
        numStr += s[i++];
      }
      if (i < s.length && (s[i] === 'e' || s[i] === 'E')) {
        const next = s[i + 1];
        if (/[0-9+-]/.test(next || '')) {
          numStr += s[i++];
          if (s[i] === '+' || s[i] === '-') numStr += s[i++];
          while (i < s.length && /[0-9]/.test(s[i])) {
            numStr += s[i++];
          }
        }
      }
      if (Number.isNaN(Number(numStr))) {
        throw new Error(`Nombre invalide : "${numStr}"`);
      }
      tokens.push({ type: 'number', value: numStr });
      continue;
    }
    if (/[a-zA-Z_]/.test(ch)) {
      let id = '';
      while (i < s.length && /[a-zA-Z0-9_]/.test(s[i])) {
        id += s[i++];
      }
      tokens.push({ type: 'ident', value: id });
      continue;
    }
    if (ch === '(') {
      tokens.push({ type: 'lparen', value: '(' });
      i++;
      continue;
    }
    if (ch === ')') {
      tokens.push({ type: 'rparen', value: ')' });
      i++;
      continue;
    }
    if (ch === ',') {
      tokens.push({ type: 'comma', value: ',' });
      i++;
      continue;
    }
    if ('+-*/^'.includes(ch)) {
      tokens.push({ type: 'op', value: ch });
      i++;
      continue;
    }
    // Support unicode pi or middle dot
    if (ch === 'π') {
      tokens.push({ type: 'ident', value: 'pi' });
      i++;
      continue;
    }
    if (ch === '·') {
      tokens.push({ type: 'op', value: '*' });
      i++;
      continue;
    }
    throw new Error(`Caractère non reconnu : "${ch}"`);
  }

  tokens.push({ type: 'eof', value: '' });
  return tokens;
}

class Parser {
  private pos = 0;
  constructor(private readonly tokens: Token[]) {}

  private peek(): Token {
    return this.tokens[this.pos];
  }

  private consume(): Token {
    return this.tokens[this.pos++];
  }

  parse(): AstNode {
    if (this.peek().type === 'eof') {
      throw new Error('Expression vide.');
    }
    const node = this.parseAddSub();
    if (this.peek().type !== 'eof') {
      throw new Error(`Jeton inattendu : "${this.peek().value}"`);
    }
    return node;
  }

  private parseAddSub(): AstNode {
    let left = this.parseMulDiv();
    while (this.peek().type === 'op' && (this.peek().value === '+' || this.peek().value === '-')) {
      const op = this.consume().value as '+' | '-';
      const right = this.parseMulDiv();
      left = { kind: 'binary', op, left, right };
    }
    return left;
  }

  private parseMulDiv(): AstNode {
    let left = this.parsePower();
    while (true) {
      const tok = this.peek();
      if (tok.type === 'op' && (tok.value === '*' || tok.value === '/')) {
        const op = this.consume().value as '*' | '/';
        const right = this.parsePower();
        left = { kind: 'binary', op, left, right };
      } else if (tok.type === 'ident' || tok.type === 'lparen' || tok.type === 'number') {
        // Implicit multiplication (e.g. 2*pi or 2pi)
        const right = this.parsePower();
        left = { kind: 'binary', op: '*', left, right };
      } else {
        break;
      }
    }
    return left;
  }

  private parsePower(): AstNode {
    let left = this.parseUnary();
    if (this.peek().type === 'op' && this.peek().value === '^') {
      this.consume();
      const right = this.parsePower();
      left = { kind: 'binary', op: '^', left, right };
    }
    return left;
  }

  private parseUnary(): AstNode {
    if (this.peek().type === 'op' && (this.peek().value === '+' || this.peek().value === '-')) {
      const op = this.consume().value as '+' | '-';
      const arg = this.parseUnary();
      return { kind: 'unary', op, arg };
    }
    return this.parsePrimary();
  }

  private parsePrimary(): AstNode {
    const tok = this.peek();
    if (tok.type === 'number') {
      this.consume();
      return { kind: 'number', value: Number(tok.value) };
    }
    if (tok.type === 'ident') {
      this.consume();
      if (this.peek().type === 'lparen') {
        this.consume();
        const args: AstNode[] = [];
        if (this.peek().type !== 'rparen') {
          args.push(this.parseAddSub());
          while (this.peek().type === 'comma') {
            this.consume();
            args.push(this.parseAddSub());
          }
        }
        if (this.peek().type !== 'rparen') {
          throw new Error(`Parenthèse fermante attendue après ${tok.value}(...)`);
        }
        this.consume();
        if (!FUNCTIONS[tok.value.toLowerCase()]) {
          throw new Error(`Fonction inconnue : "${tok.value}"`);
        }
        return { kind: 'call', name: tok.value.toLowerCase(), args };
      }
      return { kind: 'var', name: tok.value };
    }
    if (tok.type === 'lparen') {
      this.consume();
      const expr = this.parseAddSub();
      if (this.peek().type !== 'rparen') {
        throw new Error('Parenthèse fermante ")" manquante.');
      }
      this.consume();
      return expr;
    }
    throw new Error(`Syntaxe invalide près de "${tok.value || 'fin'}"`);
  }
}

function evalAst(node: AstNode, vars: Record<string, number>): number {
  switch (node.kind) {
    case 'number':
      return node.value;
    case 'var': {
      if (node.name in CONSTANTS) return CONSTANTS[node.name];
      if (node.name in vars) return vars[node.name];
      throw new Error(`Variable inconnue : "${node.name}"`);
    }
    case 'unary': {
      const v = evalAst(node.arg, vars);
      return node.op === '-' ? -v : v;
    }
    case 'binary': {
      const l = evalAst(node.left, vars);
      const r = evalAst(node.right, vars);
      switch (node.op) {
        case '+':
          return l + r;
        case '-':
          return l - r;
        case '*':
          return l * r;
        case '/':
          return r === 0 ? 0 : l / r;
        case '^':
          return Math.pow(l, r);
      }
    }
    case 'call': {
      const fn = FUNCTIONS[node.name];
      const args = node.args.map((a) => evalAst(a, vars));
      return fn(...args);
    }
  }
}

export interface CompiledSignalExpression {
  evaluate: (t: number, extraVars?: Record<string, number>) => number;
}

export function compileSignalExpression(expression: string): CompiledSignalExpression {
  const cleaned = expression.replace(/^\s*x\s*\(\s*t\s*\)\s*=\s*/i, '').trim();
  const tokens = tokenize(cleaned);
  const ast = new Parser(tokens).parse();

  // Dry-run check at t = 0
  const baseVars: Record<string, number> = {
    t: 0,
    w: 2 * Math.PI * 1000,
    f1: 1000,
    f2: 2000,
    f3: 8000,
    f0: 10,
    A: 1,
  };
  evalAst(ast, baseVars);

  return {
    evaluate: (t: number, extraVars?: Record<string, number>) => {
      baseVars.t = t;
      if (extraVars) {
        for (const key in extraVars) {
          baseVars[key] = extraVars[key];
        }
      }
      const val = evalAst(ast, baseVars);
      return Number.isFinite(val) ? val : 0;
    },
  };
}

export function sampleFormulaSignal(
  expression: string,
  fs: number,
  numSamples: number,
  extraVars?: Record<string, number>
): { time: Float64Array; samples: Float64Array } {
  const compiled = compileSignalExpression(expression);
  const time = new Float64Array(numSamples);
  const samples = new Float64Array(numSamples);
  const dt = 1 / fs;

  for (let n = 0; n < numSamples; n++) {
    const t = n * dt;
    time[n] = t;
    samples[n] = compiled.evaluate(t, extraVars);
  }

  return { time, samples };
}
