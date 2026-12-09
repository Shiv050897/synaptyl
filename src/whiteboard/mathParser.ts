/**
 * Safe, zero-eval recursive-descent mathematical expression parser for Graph Plotting.
 * Supports: x, +, -, *, /, ^, parentheses, implicit multiplication (2x, 3(x+1), x^2),
 * constants (pi, e), and functions (sin, cos, tan, sqrt, abs, log, ln, exp).
 */

type Token =
  | { kind: 'num'; val: number }
  | { kind: 'id'; val: string }
  | { kind: 'op'; val: string }
  | { kind: 'lparen' }
  | { kind: 'rparen' }

function tokenize(raw: string): Token[] {
  const cleaned = raw.trim().replace(/^y\s*=\s*/i, '').replace(/^f\s*\(\s*x\s*\)\s*=\s*/i, '')
  const out: Token[] = []
  let i = 0
  while (i < cleaned.length) {
    const ch = cleaned[i]
    if (/\s/.test(ch)) {
      i++
      continue
    }
    if (/[0-9.]/.test(ch)) {
      let numStr = ''
      while (i < cleaned.length && /[0-9.]/.test(cleaned[i])) numStr += cleaned[i++]
      const val = Number(numStr)
      if (!Number.isFinite(val)) throw new Error(`Invalid number "${numStr}"`)
      out.push({ kind: 'num', val })
      continue
    }
    if (/[a-zA-Z]/.test(ch)) {
      let id = ''
      while (i < cleaned.length && /[a-zA-Z]/.test(cleaned[i])) id += cleaned[i++]
      out.push({ kind: 'id', val: id.toLowerCase() })
      continue
    }
    if ('+-*/^'.includes(ch)) {
      out.push({ kind: 'op', val: ch })
      i++
      continue
    }
    if (ch === '(') {
      out.push({ kind: 'lparen' })
      i++
      continue
    }
    if (ch === ')') {
      out.push({ kind: 'rparen' })
      i++
      continue
    }
    throw new Error(`Unsupported character "${ch}"`)
  }

  // Insert implicit multiplication tokens (e.g., 2x -> 2*x, 3(x+1) -> 3*(x+1), )x -> )*x)
  const withImplicit: Token[] = []
  const funcs = new Set(['sin', 'cos', 'tan', 'sqrt', 'abs', 'log', 'ln', 'exp'])
  for (let k = 0; k < out.length; k++) {
    const cur = out[k]
    const prev = withImplicit[withImplicit.length - 1]
    if (prev) {
      const prevIsVal =
        prev.kind === 'num' ||
        prev.kind === 'rparen' ||
        (prev.kind === 'id' && !funcs.has(prev.val))
      const curStartsVal =
        cur.kind === 'id' || cur.kind === 'lparen' || cur.kind === 'num'
      if (prevIsVal && curStartsVal) {
        withImplicit.push({ kind: 'op', val: '*' })
      }
    }
    withImplicit.push(cur)
  }
  return withImplicit
}

export function compileMathFunction(expression: string): (x: number) => number {
  const tokens = tokenize(expression)
  if (tokens.length === 0) throw new Error('Enter an expression such as x^2 - 2 or sin(x)')

  return (xVal: number): number => {
    let pos = 0

    function peek(): Token | undefined {
      return tokens[pos]
    }
    function consume(): Token {
      return tokens[pos++]
    }

    function parseExpr(): number {
      let left = parseTerm()
      while (peek()?.kind === 'op' && (peek() as { val: string }).val === '+' || (peek()?.kind === 'op' && (peek() as { val: string }).val === '-')) {
        const op = (consume() as { val: string }).val
        const right = parseTerm()
        left = op === '+' ? left + right : left - right
      }
      return left
    }

    function parseTerm(): number {
      let left = parsePower()
      while (peek()?.kind === 'op' && ((peek() as { val: string }).val === '*' || (peek() as { val: string }).val === '/')) {
        const op = (consume() as { val: string }).val
        const right = parsePower()
        left = op === '*' ? left * right : left / right
      }
      return left
    }

    function parsePower(): number {
      const base = parseUnary()
      if (peek()?.kind === 'op' && (peek() as { val: string }).val === '^') {
        consume()
        const exp = parsePower()
        return Math.pow(base, exp)
      }
      return base
    }

    function parseUnary(): number {
      if (peek()?.kind === 'op' && (peek() as { val: string }).val === '-') {
        consume()
        return -parseUnary()
      }
      if (peek()?.kind === 'op' && (peek() as { val: string }).val === '+') {
        consume()
        return parseUnary()
      }
      return parsePrimary()
    }

    function parsePrimary(): number {
      const tok = peek()
      if (!tok) return NaN
      if (tok.kind === 'num') {
        consume()
        return tok.val
      }
      if (tok.kind === 'lparen') {
        consume()
        const val = parseExpr()
        if (peek()?.kind === 'rparen') consume()
        return val
      }
      if (tok.kind === 'id') {
        consume()
        if (tok.val === 'x') return xVal
        if (tok.val === 'pi') return Math.PI
        if (tok.val === 'e') return Math.E
        // Function call
        let arg = 0
        if (peek()?.kind === 'lparen') {
          consume()
          arg = parseExpr()
          if (peek()?.kind === 'rparen') consume()
        } else {
          arg = parseUnary()
        }
        switch (tok.val) {
          case 'sin':
            return Math.sin(arg)
          case 'cos':
            return Math.cos(arg)
          case 'tan':
            return Math.tan(arg)
          case 'sqrt':
            return Math.sqrt(arg)
          case 'abs':
            return Math.abs(arg)
          case 'log':
            return Math.log10(arg)
          case 'ln':
            return Math.log(arg)
          case 'exp':
            return Math.exp(arg)
          default:
            return NaN
        }
      }
      return NaN
    }

    return parseExpr()
  }
}

export const MATH_QUICK_SYMBOLS = [
  '½',
  '⅓',
  '¼',
  '⅔',
  '¾',
  'π',
  '√',
  '∑',
  '∫',
  '±',
  '≠',
  '≤',
  '≥',
  '∞',
  'θ',
  '∠',
  '⊥',
  '∥',
  '△',
  '°',
  '×',
  '÷',
  '²',
  '³',
]
