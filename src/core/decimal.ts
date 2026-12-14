/**
 * Minimal big-number type: value = mantissa * 10^exponent, mantissa in [1, 10).
 * v1 numbers fit in a double, but later layers will not; saves store Decimals
 * as strings from day one so the format never has to change.
 */
export class Decimal {
  constructor(
    readonly mantissa: number,
    readonly exponent: number,
  ) {}

  static zero(): Decimal {
    return new Decimal(0, 0);
  }

  static from(value: number | string): Decimal {
    const n = typeof value === 'string' ? Number(value) : value;
    if (!Number.isFinite(n) || n === 0) return Decimal.zero();
    const exponent = Math.floor(Math.log10(Math.abs(n)));
    return new Decimal(n / 10 ** exponent, exponent).normalized();
  }

  private normalized(): Decimal {
    if (this.mantissa === 0) return Decimal.zero();
    let { mantissa, exponent } = this;
    while (Math.abs(mantissa) >= 10) { mantissa /= 10; exponent += 1; }
    while (Math.abs(mantissa) < 1) { mantissa *= 10; exponent -= 1; }
    return new Decimal(mantissa, exponent);
  }

  add(other: Decimal): Decimal {
    if (this.mantissa === 0) return other;
    if (other.mantissa === 0) return this;
    const diff = this.exponent - other.exponent;
    if (diff > 17) return this;
    if (diff < -17) return other;
    const mantissa = this.mantissa + other.mantissa / 10 ** diff;
    return new Decimal(mantissa, this.exponent).normalized();
  }

  sub(other: Decimal): Decimal {
    return this.add(new Decimal(-other.mantissa, other.exponent));
  }

  mul(other: Decimal | number): Decimal {
    const o = typeof other === 'number' ? Decimal.from(other) : other;
    return new Decimal(this.mantissa * o.mantissa, this.exponent + o.exponent).normalized();
  }

  div(other: Decimal | number): Decimal {
    const o = typeof other === 'number' ? Decimal.from(other) : other;
    return new Decimal(this.mantissa / o.mantissa, this.exponent - o.exponent).normalized();
  }

  cmp(other: Decimal): number {
    if (this.exponent !== other.exponent) return this.exponent < other.exponent ? -1 : 1;
    if (this.mantissa === other.mantissa) return 0;
    return this.mantissa < other.mantissa ? -1 : 1;
  }

  gte(other: Decimal): boolean { return this.cmp(other) >= 0; }

  toNumber(): number {
    return this.mantissa * 10 ** this.exponent;
  }

  toString(): string {
    if (this.mantissa === 0) return '0';
    return `${this.mantissa}e${this.exponent}`;
  }
}
