// ReactionForge version: 0.4.0
"use strict";

(() => {
    //#region Numeric representation

    const bigNumberBits = new DataView(new ArrayBuffer(8));
    const bigNumberSuffixes = Object.freeze([``, `k`, `m`, `b`, `t`, `qa`, `qu`, `sx`, `sp`, `o`, `n`, `d`]);

    //Use explicit byte order. Exponent extraction must also work on subnormal Numbers.
    const normalizeBigNumber = (significand, exponent) => {
        if (typeof significand !== `number` || !Number.isFinite(significand))
            throw new TypeError(`BigNumber significand must be a finite Number.`);

        if (typeof exponent !== `bigint` && (typeof exponent !== `number` || !Number.isFinite(exponent) || Math.abs(exponent) > Number.MAX_SAFE_INTEGER))
            throw new RangeError(`BigNumber exponent must be finite and within the safe integer range.`);

        if (significand === 0)
            return [0, 0];

        const integerExponent = typeof exponent === `bigint` ? exponent : BigInt(Math.trunc(exponent));
        const fractionalExponent = typeof exponent === `bigint` ? 0 : exponent - Math.trunc(exponent);
        bigNumberBits.setFloat64(0, significand);
        let high = bigNumberBits.getUint32(0);
        let shift = ((high >>> 20) & 0x7FF) - 1023;
        if (shift === -1023) {
            significand *= 2 ** 52;
            bigNumberBits.setFloat64(0, significand);
            high = bigNumberBits.getUint32(0);
            shift = ((high >>> 20) & 0x7FF) - 1023 - 52;
        }

        bigNumberBits.setUint32(0, ((high & 0x800FFFFF) | 0x3FF00000) >>> 0);
        significand = bigNumberBits.getFloat64(0) * (2 ** fractionalExponent);
        if (Math.abs(significand) >= 2) {
            significand *= 0.5;
            shift++;
        }
        else if (Math.abs(significand) < 1) {
            significand *= 2;
            shift--;
        }

        const normalizedExponent = integerExponent + BigInt(shift);
        if (normalizedExponent > BigInt(Number.MAX_SAFE_INTEGER) || normalizedExponent < BigInt(Number.MIN_SAFE_INTEGER))
            throw new RangeError(`BigNumber exponent is outside the safe integer range.`);

        return [significand, Number(normalizedExponent)];
    };
    const bigNumberOperand = (value) => {
        if (value instanceof BigNumber)
            return value;

        if (typeof value === `number`)
            return new BigNumber(value);

        throw new TypeError(`Expected a BigNumber or finite Number.`);
    };
    const validateDecimalPlaces = (decimals) => {
        if (!Number.isInteger(decimals) || decimals < 0 || decimals > 100)
            throw new RangeError(`Decimal places must be an integer from 0 to 100.`);
    };
    const removeNumericTrailingZeros = (text) => text.includes(`.`) ? text.replace(/0+$/, ``).replace(/\.$/, ``) : text;

    //#endregion Numeric representation

    let BigNumber = class BigNumber {
        //#region Construction and ownership

        constructor(significand = 0, exponent = 0) {
            if (typeof exponent !== `number`)
                throw new TypeError(`BigNumber exponent must be a Number.`);

            const normalized = normalizeBigNumber(significand, exponent);
            this._significand = normalized[0];
            this._exponent = normalized[1];
        }
        static create(significand, exponent = 0) {
            return new BigNumber(significand, exponent);
        }
        static from(value) {
            if (typeof value === `string`)
                return BigNumber.parse(value);

            return bigNumberOperand(value).clone;
        }
        static _fromParts(significand, exponent) {
            const normalized = normalizeBigNumber(significand, exponent);
            const result = Object.create(BigNumber.prototype);
            result._significand = normalized[0];
            result._exponent = normalized[1];
            return result;
        }
        _assertMutable() {
            if (Object.isFrozen(this))
                throw new Error(`Cannot mutate a frozen BigNumber. Clone it first.`);
        }
        _commit(other) {
            this._assertMutable();
            this._significand = other._significand;
            this._exponent = other._exponent;
            return this;
        }
        freeze() {
            return Object.freeze(this);
        }
        get isFrozen() {
            return Object.isFrozen(this);
        }
        get clone() {
            return BigNumber._fromParts(this._significand, this._exponent);
        }
        get significand() {
            return this._significand;
        }
        set significand(value) {
            this._assertMutable();
            this._commit(new BigNumber(value, this._exponent));
        }
        get exponent() {
            return this._exponent;
        }
        set exponent(value) {
            this._assertMutable();
            this._commit(new BigNumber(this._significand, value));
        }
        set(value) {
            this._assertMutable();
            return this._commit(bigNumberOperand(value));
        }
        valueOf() {
            throw new TypeError(`Use BigNumber arithmetic or an explicit toNumber() conversion.`);
        }

        //#endregion Construction and ownership

        //#region Constants and parsing

        static LOG2_OF_10 = Math.log2(10);
        static LOG10_OF_2 = Math.log10(2);
        static LN_OF_2 = Math.LN2;
        static get ZERO() { return new BigNumber(0); }
        static get ONE() { return new BigNumber(1); }
        static get NEGATIVE_ONE() { return new BigNumber(-1); }
        static get HALF() { return new BigNumber(0.5); }
        static get HUNDRED() { return new BigNumber(100); }

        static fromBase10Exp(significand, exponentBase10 = 0) {
            if (typeof significand !== `number` || !Number.isFinite(significand))
                throw new TypeError(`Decimal significand must be finite.`);

            if (typeof exponentBase10 !== `number` || !Number.isFinite(exponentBase10))
                throw new TypeError(`Decimal exponent must be finite.`);

            if (significand === 0)
                return BigNumber.ZERO;

            const small = significand * (10 ** exponentBase10);
            if (Number.isFinite(small) && small !== 0)
                return new BigNumber(small);

            const base = new BigNumber(significand);
            const power = new BigNumber(1, exponentBase10 * Math.log2(10));
            return base.multiply(power);
        }
        static parse(text) {
            if (typeof text !== `string`)
                throw new TypeError(`BigNumber text must be a string.`);

            const match = /^([+-]?(?:\d+(?:\.\d*)?|\.\d+))(?:[eE]([+-]?\d+))?(qa|qu|sx|sp|[kmbtond])?$/i.exec(text.trim());
            if (match === null)
                throw new SyntaxError(`Invalid BigNumber: ${text}`);

            let significand = Number(match[1]);
            let exponent = Number(match[2] ?? 0) + (match[3] === undefined ? 0 : bigNumberSuffixes.indexOf(match[3].toLowerCase()) * 3);
            if (!Number.isFinite(significand) || significand === 0 && /[1-9]/.test(match[1])) {
                const unsigned = match[1].replace(/^[+-]/, ``);
                const decimalPoint = unsigned.includes(`.`) ? unsigned.indexOf(`.`) : unsigned.length;
                const digits = unsigned.replace(`.`, ``);
                const first = digits.search(/[1-9]/);
                const sign = match[1].startsWith(`-`) ? `-` : ``;
                significand = Number(`${sign}${digits[first]}.${digits.slice(first + 1)}`);
                exponent += decimalPoint - first - 1;
            }

            return BigNumber.fromBase10Exp(significand, exponent);
        }
        static tryParse(text) {
            try {
                return BigNumber.parse(text);
            }
            catch (error) {
                if (error instanceof SyntaxError || error instanceof TypeError || error instanceof RangeError)
                    return null;

                throw error;
            }
        }

        //#endregion Constants and parsing

        //#region Comparison

        get isPositive() { return this._significand > 0; }
        get isZero() { return this._significand === 0; }
        get isNegative() { return this._significand < 0; }

        equals(other) {
            other = bigNumberOperand(other);
            return this._significand === other._significand && this._exponent === other._exponent;
        }
        notEquals(other) { return !this.equals(other); }
        compareTo(other) {
            other = bigNumberOperand(other);
            const sign = Math.sign(this._significand);
            const otherSign = Math.sign(other._significand);
            if (sign !== otherSign)
                return Math.sign(sign - otherSign);

            if (sign === 0)
                return 0;

            if (this._exponent !== other._exponent)
                return Math.sign(this._exponent - other._exponent) * sign;

            return Math.sign(this._significand - other._significand);
        }
        lessThan(other) { return this.compareTo(other) < 0; }
        greaterThan(other) { return this.compareTo(other) > 0; }
        lessThanOrEqual(other) { return this.compareTo(other) <= 0; }
        greaterThanOrEqual(other) { return this.compareTo(other) >= 0; }
        min(other) { return this.lessThan(other) ? this.clone : bigNumberOperand(other).clone; }
        max(other) { return this.greaterThan(other) ? this.clone : bigNumberOperand(other).clone; }
        static min(left, right) { return bigNumberOperand(left).min(right); }
        static max(left, right) { return bigNumberOperand(left).max(right); }
        isFinite() {
            return Number.isFinite(this._significand) && Number.isSafeInteger(this._exponent);
        }

        //#endregion Comparison

        //#region Arithmetic

        add(other) {
            other = bigNumberOperand(other);
            if (this.isZero)
                return other.clone;

            if (other.isZero)
                return this.clone;

            const exponent = Math.max(this._exponent, other._exponent);
            return BigNumber._fromParts(this._significand * (2 ** (this._exponent - exponent)) + other._significand * (2 ** (other._exponent - exponent)), exponent);
        }
        addI(other) {
            this._assertMutable();
            return this._commit(this.add(other));
        }
        subtract(other) { return this.add(bigNumberOperand(other).negative()); }
        subtractI(other) {
            this._assertMutable();
            return this._commit(this.subtract(other));
        }
        multiply(other) {
            other = bigNumberOperand(other);
            return BigNumber._fromParts(this._significand * other._significand, BigInt(this._exponent) + BigInt(other._exponent));
        }
        multiplyI(other) {
            this._assertMutable();
            return this._commit(this.multiply(other));
        }
        divide(other) {
            other = bigNumberOperand(other);
            if (other.isZero)
                throw new RangeError(`Cannot divide by zero.`);

            return BigNumber._fromParts(this._significand / other._significand, BigInt(this._exponent) - BigInt(other._exponent));
        }
        divideI(other) {
            this._assertMutable();
            return this._commit(this.divide(other));
        }
        mod(other) {
            other = bigNumberOperand(other);
            if (other.isZero)
                throw new RangeError(`Cannot take remainder by zero.`);

            if (this.abs().lessThan(other.abs()))
                return this.clone;

            //Remainder is exact for the represented binary values, even when their
            //exponent gap is too large to form a useful floating-point quotient.
            const minimumExponent = BigInt(other._exponent) - 52n;
            const leftInteger = BigInt(Math.abs(this._significand) * (2 ** 52));
            const rightInteger = BigInt(Math.abs(other._significand) * (2 ** 52));
            const leftShift = BigInt(this._exponent) - BigInt(other._exponent);
            let remainder = leftInteger % rightInteger;
            let factor = 2n;
            let shift = leftShift;
            while (shift > 0n) {
                if ((shift & 1n) !== 0n)
                    remainder = (remainder * factor) % rightInteger;

                factor = (factor * factor) % rightInteger;
                shift >>= 1n;
            }

            return BigNumber._fromParts(Number(remainder) * Math.sign(this._significand), minimumExponent);
        }
        modI(other) {
            this._assertMutable();
            return this._commit(this.mod(other));
        }
        negative() { return BigNumber._fromParts(-this._significand, this._exponent); }
        negativeI() {
            this._assertMutable();
            return this._commit(this.negative());
        }
        abs() { return BigNumber._fromParts(Math.abs(this._significand), this._exponent); }
        absI() {
            this._assertMutable();
            return this._commit(this.abs());
        }
        _rounded(method) {
            if (this._exponent >= 52)
                return this.clone;

            const number = this._exponent < -1074 ? Math.sign(this._significand) * Number.MIN_VALUE : this._significand * (2 ** this._exponent);
            return new BigNumber(method(number));
        }
        trunc() { return this._rounded(Math.trunc); }
        floor() { return this._rounded(Math.floor); }
        ceil() { return this._rounded(Math.ceil); }
        round() { return this._rounded(Math.round); }
        truncI() { this._assertMutable(); return this._commit(this.trunc()); }
        floorI() { this._assertMutable(); return this._commit(this.floor()); }
        ceilI() { this._assertMutable(); return this._commit(this.ceil()); }
        roundI() { this._assertMutable(); return this._commit(this.round()); }
        toWholeNumber() {
            const wholeNumber = this.trunc();
            return { wholeNumber, remainder: this.subtract(wholeNumber) };
        }
        pow(exponent) {
            exponent = bigNumberOperand(exponent);
            if (exponent.isZero)
                return BigNumber.ONE;

            if (this.isZero) {
                if (exponent.isNegative)
                    throw new RangeError(`Zero cannot have a negative power.`);

                return BigNumber.ZERO;
            }

            if (this.abs().equals(1)) {
                if (this.isPositive)
                    return BigNumber.ONE;

                if (!exponent.trunc().equals(exponent))
                    throw new RangeError(`A negative base requires an integer exponent.`);

                return exponent.mod(2).isZero ? BigNumber.ONE : BigNumber.NEGATIVE_ONE;
            }

            if (exponent._exponent < -1074) {
                if (this.isNegative)
                    throw new RangeError(`A negative base requires an integer exponent.`);

                //Even the largest supported log2(base) times this exponent is far
                //below significand precision. Narrowing the exponent would throw,
                //but the correctly represented power is exactly one.
                return BigNumber.ONE;
            }

            return this.powNumberExponent(exponent.toNumber());
        }
        powI(exponent) {
            this._assertMutable();
            return this._commit(this.pow(exponent));
        }
        powNumberExponent(exponent) {
            if (typeof exponent !== `number` || !Number.isFinite(exponent))
                throw new TypeError(`Power exponent must be finite.`);

            if (exponent === 0)
                return BigNumber.ONE;

            if (this.isZero) {
                if (exponent < 0)
                    throw new RangeError(`Zero cannot have a negative power.`);

                return BigNumber.ZERO;
            }

            if (this.isNegative && !Number.isInteger(exponent))
                throw new RangeError(`A negative base requires an integer exponent.`);

            if (Number.isSafeInteger(exponent)) {
                let power = Math.abs(exponent);
                let factor = exponent < 0 ? BigNumber.ONE.divide(this) : this.clone;
                let result = BigNumber.ONE;
                while (power > 0) {
                    if (power % 2 === 1)
                        result = result.multiply(factor);

                    power = Math.floor(power / 2);
                    if (power > 0)
                        factor = factor.multiply(factor);
                }

                return result;
            }

            const sign = this.isNegative && exponent % 2 !== 0 ? -1 : 1;
            return new BigNumber(sign, this.abs().log2Number() * exponent);
        }
        powNumberExponentI(exponent) {
            this._assertMutable();
            return this._commit(this.powNumberExponent(exponent));
        }
        sqrt() { return this.powNumberExponent(0.5); }
        multiplyByPow10(exponent) { return this.multiply(BigNumber.fromBase10Exp(1, exponent)); }

        //#endregion Arithmetic

        //#region Logarithms and progress

        log2Number() {
            if (!this.isPositive)
                throw new RangeError(`Logarithms require a positive value.`);

            return Math.log2(this._significand) + this._exponent;
        }
        log10Number() {
            if (!this.isPositive)
                throw new RangeError(`Logarithms require a positive value.`);

            return Math.log10(this._significand) + this._exponent * Math.LOG10E * Math.LN2;
        }
        lnNumber() { return this.log2Number() * Math.LN2; }
        logNumber(base) {
            if (base instanceof BigNumber) {
                if (!base.isPositive || base.equals(1))
                    throw new RangeError(`Logarithm base must be positive and different from one.`);

                return this.log2Number() / base.log2Number();
            }

            if (typeof base !== `number` || !Number.isFinite(base) || base <= 0 || base === 1)
                throw new RangeError(`Logarithm base must be positive and different from one.`);

            return this.log2Number() / Math.log2(base);
        }
        log2() { return new BigNumber(this.log2Number()); }
        log10() { return new BigNumber(this.log10Number()); }
        ln() { return new BigNumber(this.lnNumber()); }
        log(base) { return new BigNumber(this.logNumber(base)); }
        log2I() { this._assertMutable(); return this._commit(this.log2()); }
        log10I() { this._assertMutable(); return this._commit(this.log10()); }
        lnI() { this._assertMutable(); return this._commit(this.ln()); }
        logI(base) { this._assertMutable(); return this._commit(this.log(base)); }
        linearProgress(start, end) {
            start = bigNumberOperand(start);
            end = bigNumberOperand(end);
            if (start.greaterThanOrEqual(end) || this.lessThanOrEqual(start))
                return BigNumber.ZERO;

            if (this.greaterThanOrEqual(end))
                return BigNumber.ONE;

            return this.subtract(start).divide(end.subtract(start));
        }
        logarithmicProgress(start, end) {
            start = bigNumberOperand(start);
            end = bigNumberOperand(end);
            if (!start.isPositive || !end.isPositive || !this.isPositive)
                throw new RangeError(`Logarithmic progress requires positive values.`);

            if (start.greaterThanOrEqual(end) || this.lessThanOrEqual(start))
                return BigNumber.ZERO;

            if (this.greaterThanOrEqual(end))
                return BigNumber.ONE;

            return new BigNumber(this.divide(start).log2Number() / end.divide(start).log2Number());
        }

        //#endregion Logarithms and progress

        //#region Conversion and display

        _numberOrNull() {
            if (this.isZero)
                return 0;

            if (this._exponent > 1023 || this._exponent < -1074)
                return null;

            const result = this._significand * (2 ** this._exponent);
            return Number.isFinite(result) && result !== 0 ? result : null;
        }
        toNumber() {
            const result = this._numberOrNull();
            if (result === null)
                throw new RangeError(`BigNumber is outside the finite, nonzero Number range.`);

            return result;
        }
        static toNumberStatic(value) { return bigNumberOperand(value).toNumber(); }
        tryToNumberI() { return this._numberOrNull() ?? this; }
        tryToNumber() { return this._numberOrNull() ?? this.clone; }
        toBase2() { return { significand: this._significand, exponent: this._exponent }; }
        toBase10() {
            if (this.isZero)
                return { significand: 0, exponent: 0 };

            const number = this._numberOrNull();
            if (number !== null) {
                const parts = number.toExponential(16).split(`e`);
                return { significand: Number(parts[0]), exponent: Number(parts[1]) };
            }

            const logarithm = this.abs().log10Number();
            const exponent = Math.floor(logarithm);
            return { significand: Math.sign(this._significand) * (10 ** (logarithm - exponent)), exponent };
        }
        s(decimals = 2, scientific = false, removeTrailingZeros = true) {
            validateDecimalPlaces(decimals);
            if (typeof scientific !== `boolean` || typeof removeTrailingZeros !== `boolean`)
                throw new TypeError(`Formatting flags must be booleans.`);

            if (this.significand === 0) {
                return `0${(!removeTrailingZeros && decimals > 0 ? `.${"0".repeat(decimals)}` : "")}`;
            }

            const { significand: base10Significand, exponent: base10CombinedExponentInt } = this.toBase10();
            const negative = base10Significand < 0;
            let s = (negative ? -base10Significand : base10Significand).toString();
            let exp = base10CombinedExponentInt;

            s = s.replace(".", "");

            let frontZeros = 0;
            if (exp < 0) {
                const willRoundUp = -exp === decimals + 1 && s[0] >= '5' && s[0] <= '9' && (!scientific || exp > -4);
                const newExp = willRoundUp ? exp + 1 : exp;
                if (exp < 0 && (-newExp <= decimals) && (!scientific || newExp > -3)) {
                    frontZeros = -exp;
                }
            }

            const frontSize = exp >= 0 && (!scientific || exp < 3) && exp < 36 ? exp % 3 + 1 : 1;
            s = BigNumber.roundToSize(s, decimals + frontSize - frontZeros);
            if (s === "") {
                s = "1";
                exp++;
                if (frontZeros !== 0)
                    frontZeros = -exp;
            }

            const noExponent = exp >= 0 ? exp < 3 : exp > -3 && -exp <= decimals;

            if (frontZeros > 0)
                s = "0".repeat(frontZeros) + s;

            if (s.length < 1 + decimals)
                s += "0".repeat(1 + decimals - s.length);

            if (!noExponent && (scientific && exp >= 3 || exp >= 36 || (exp < -decimals ? true : scientific))) {
                const front = s.substring(0, 1);
                const d = s.substring(1);
                const result = `${(negative ? "-" : "")}${front}${(d.length > 0 ? `.${d}` : "")}`;
                return (removeTrailingZeros ? removeNumericTrailingZeros(result) : result) + `e${exp}`;
            }
            else {
                if (exp > 0) {
                    const abrGroup = Math.floor(exp / 3);
                    const expAbr = bigNumberSuffixes[abrGroup];
                    if (expAbr === undefined)
                        throw new RangeError(`Unknown abbreviation group: ${abrGroup}`);

                    const groupExp = abrGroup * 3;
                    const frontExp = exp - groupExp;
                    const frontLength = frontExp + 1;
                    if (s.length < frontLength) {
                        s += '0'.repeat(frontExp - (s.length - 1));
                    }

                    if (s.length === frontLength) {
                        if (decimals > 0 && !removeTrailingZeros) {
                            s += `.${'0'.repeat(decimals)}`;
                        }
                    }
                    else {
                        s = s.substring(0, frontLength) + (decimals > 0 ? `.${s.substring(frontLength)}` : "");
                        const missingZeros = frontLength + 1 + decimals - s.length;
                        if (missingZeros > 0 && !removeTrailingZeros)
                            s += '0'.repeat(missingZeros);
                    }

                    return `${(negative ? "-" : "")}${(removeTrailingZeros ? removeNumericTrailingZeros(s) : s)}${expAbr}`;
                }
                else {
                    const front = s.substring(0, 1);
                    const d = s.substring(1);
                    const result = `${(negative ? "-" : "")}${front}${(d.length > 0 ? `.${d}` : "")}`;
                    return removeTrailingZeros ? removeNumericTrailingZeros(result) : result;
                }
            }
        }
        static roundToSize(s, size) {
            if (typeof s !== `string` || !/^\d+$/.test(s))
                throw new TypeError(`Digits must be a nonempty string of decimal digits.`);

            if (!Number.isSafeInteger(size) || size < 0)
                throw new RangeError(`Digit count must be a nonnegative safe integer.`);

            if (s.length < size + 1)
                return s;

            if (s.length !== size + 1)
                s = s.substring(0, size + 1);

            const last = s[size];
            if (last >= '5' && last <= '9') {
                let lastIndex = size - 1;
                while (lastIndex >= 0 && s[lastIndex] === '9') {
                    lastIndex--;
                }

                if (lastIndex < 0) {
                    return "";//Overflow with carry of 1.
                }
                else {
                    s = s.substring(0, lastIndex) + String.fromCharCode(s.charCodeAt(lastIndex) + 1);
                    return s;
                }
            }
            else {
                return s.substring(0, size);
            }
        }
        toString() { return this.s(); }
        toFullString() { return `${this.s()} (${this._significand} * 2^${this._exponent})`; }
        toBinaryFullString() {
            return `${this.toFullString()} S: ${this._significand.toString(2)}, E: ${this._exponent.toString(2)}`;
        }
        percentString(decimals = 2) { return `${this.multiply(100).s(decimals)}%`; }
        toTime(decimals = 2, scientific = false, removeTrailingZeros = true) {
            validateDecimalPlaces(decimals);
            if (this.isNegative)
                throw new RangeError(`Duration cannot be negative.`);

            let days = this.divide(86400).floor();
            const precision = 10 ** decimals;
            let remainder = Math.round(this.mod(86400).toNumber() * precision) / precision;
            if (remainder >= 86400) {
                days = days.add(1);
                remainder = 0;
            }

            const hours = Math.floor(remainder / 3600);
            const minutes = Math.floor(remainder % 3600 / 60);
            const seconds = new BigNumber(remainder % 60).s(decimals, false, removeTrailingZeros);
            const parts = [];
            if (!days.isZero)
                parts.push(`${days.s(decimals, scientific, removeTrailingZeros)} days`);

            if (hours !== 0)
                parts.push(`${hours} hr`);

            if (minutes !== 0)
                parts.push(`${minutes} min`);

            if (seconds !== `0` || parts.length === 0)
                parts.push(`${seconds} sec`);

            return parts.join(`, `);
        }

        //#endregion Conversion and display
    };

    //Constants are frozen before publication, rather than detecting changes afterward.
    for (const [name, value] of [[`ZERO_`, 0], [`ONE_`, 1], [`NEGATIVE_ONE_`, -1], [`HALF_`, 0.5], [`HUNDRED_`, 100]]) {
        Object.defineProperty(BigNumber, name, { value: new BigNumber(value).freeze(), enumerable: true });
    }

    //#region Exact integer arithmetic

    const fractionMaxSafe = Number.MAX_SAFE_INTEGER;
    const fractionBigMaxSafe = BigInt(fractionMaxSafe);
    const fractionReduced = Symbol(`reduced fraction`);
    const fractionGcd = (left, right) => {
        while (right !== 0) {
            const next = left % right;
            left = right;
            right = next;
        }

        return Math.abs(left);
    };
    const fractionBigGcd = (left, right) => {
        while (right !== 0n) {
            const next = left % right;
            left = right;
            right = next;
        }

        return left < 0n ? -left : left;
    };
    const fractionInteger = value => {
        if (!Number.isSafeInteger(value))
            throw new RangeError(`Fraction components must be safe integers.`);

        return value === 0 ? 0 : value;
    };
    const fractionBigInteger = value => {
        if (typeof value === `bigint`)
            return value;

        return BigInt(fractionInteger(value));
    };
    const fractionFitsNumber = value => value >= -fractionBigMaxSafe && value <= fractionBigMaxSafe;

    //Cross cancellation before multiplication prevents avoidable overflow.
    //A null result signals an unsafe intermediate, never an approximate result.
    const createFractionCalculator = (zero, gcd, safe) => (a, b, c, d, operation) => {
        let numerator;
        let denominator;
        if (operation === `add` || operation === `subtract`) {
            const common = gcd(b, d);
            const left = a * (d / common);
            const right = c * (b / common);
            if (!safe(left) || !safe(right))
                return null;

            const sum = operation === `add` ? left + right : left - right;
            if (!safe(sum))
                return null;

            const reduction = gcd(sum, common);
            numerator = sum / reduction;
            denominator = (b / common) * (d / reduction);
        }
        else {
            if (operation === `divide`) {
                if (c === zero)
                    throw new RangeError(`Cannot divide by zero.`);

                [c, d] = [d, c];
            }

            const first = gcd(a, d);
            const second = gcd(c, b);
            numerator = (a / first) * (c / second);
            denominator = (b / second) * (d / first);
        }

        return safe(numerator) && safe(denominator) ? [numerator, denominator] : null;
    };
    const fractionCalculate = createFractionCalculator(0, fractionGcd, Number.isSafeInteger);
    const fractionBigCalculate = createFractionCalculator(0n, fractionBigGcd, () => true);

    //Convert huge ratios without converting both operands to Infinity or losing
    //subnormal results. Round the exact binary significand to nearest, ties to even.
    const fractionBigToNumber = (numerator, denominator) => {
        if (fractionFitsNumber(numerator) && fractionFitsNumber(denominator))
            return Number(numerator) / Number(denominator);

        if (numerator === 0n)
            return 0;

        const negative = numerator < 0n;
        const absolute = negative ? -numerator : numerator;
        let exponent = absolute.toString(2).length - denominator.toString(2).length;
        if (exponent > 1024)
            return negative ? -Infinity : Infinity;

        if (exponent < -1075)
            return negative ? -0 : 0;

        if (exponent >= 0 ? absolute < (denominator << BigInt(exponent)) : (absolute << BigInt(-exponent)) < denominator)
            exponent--;

        if (exponent > 1023)
            return negative ? -Infinity : Infinity;

        if (exponent < -1075)
            return negative ? -0 : 0;

        const shift = 52 - Math.max(-1022, exponent);
        const top = shift >= 0 ? absolute << BigInt(shift) : absolute;
        const bottom = shift < 0 ? denominator << BigInt(-shift) : denominator;
        let significand = top / bottom;
        const twiceRemainder = 2n * (top % bottom);
        if (twiceRemainder > bottom || twiceRemainder === bottom && significand % 2n !== 0n)
            significand++;

        const value = Number(significand) * 2 ** -shift;
        return negative ? -value : value;
    };

    const fractionParseBig = source => {
        if (typeof source !== `string`)
            throw new TypeError(`Fraction text must be a string.`);

        const text = source.trim();
        const ratio = /^([+-]?\d+)\/([+-]?\d+)$/.exec(text);
        if (ratio)
            return new BigFraction(BigInt(ratio[1]), BigInt(ratio[2]));

        const decimal = /^([+-]?)(?:(\d+)(?:\.(\d*))?|\.(\d+))(?:[eE]([+-]?\d+))?$/.exec(text);
        if (!decimal)
            throw new SyntaxError(`Invalid fraction: ${source}`);

        const fractional = decimal[3] ?? decimal[4] ?? ``;
        const exponent = Number(decimal[5] ?? 0);
        const scale = fractional.length - exponent;
        if (!Number.isSafeInteger(exponent) || !Number.isSafeInteger(scale))
            throw new RangeError(`Fraction decimal exponent is outside the safe integer range.`);

        let numerator = BigInt((decimal[2] ?? `0`) + fractional);
        if (decimal[1] === `-`)
            numerator = -numerator;

        if (numerator === 0n)
            return new BigFraction(0n);

        return scale < 0 ? new BigFraction(numerator * 10n ** BigInt(-scale)) : new BigFraction(numerator, 10n ** BigInt(scale));
    };

    //#endregion Exact integer arithmetic

    //#region Fraction base

    let FractionBase = class FractionBase {
        constructor() {
            if (new.target === FractionBase)
                throw new TypeError(`FractionBase is abstract.`);
        }

        static from(value) {
            if (value instanceof FractionBase)
                return value;

            if (typeof value === `bigint`)
                return fractionFitsNumber(value) ? new Fraction(Number(value)) : new BigFraction(value);

            if (typeof value === `string`)
                return FractionBase.parse(value);

            if (typeof value !== `number` || !Number.isFinite(value))
                throw new TypeError(`Expected a finite number, bigint, fraction, or numeric string.`);

            if (Number.isInteger(value))
                return new Fraction(value);

            //Number inputs use their shortest round-trip decimal spelling, not the
            //exact binary floating-point representation. Use text for exact literals.
            return FractionBase.parse(String(value));
        }
        static parse(source) {
            return fractionParseBig(source).compact();
        }

        //Arithmetic is returning, not mutating: a result can change representation
        //without changing the identity or type of any previously published value.
        add(other) { return this._calculate(FractionBase.from(other), `add`); }
        subtract(other) { return this._calculate(FractionBase.from(other), `subtract`); }
        multiply(other) { return this._calculate(FractionBase.from(other), `multiply`); }
        divide(other) { return this._calculate(FractionBase.from(other), `divide`); }
        mod(other) {
            other = FractionBase.from(other);
            return this.subtract(this.divide(other).trunc().multiply(other));
        }
        pow(exponent) {
            const exact = FractionBase.from(exponent);
            if (BigInt(exact.denominator) !== 1n)
                throw new RangeError(`Exact Fraction powers require an integer exponent; convert explicitly for approximate powers.`);
            let power = BigInt(exact.numerator);
            let base = power < 0n ? this.inverse() : this;
            if (power < 0n) power = -power;
            let result = new Fraction(1);
            while (power > 0n) {
                if (power & 1n) result = result.multiply(base);
                power >>= 1n;
                if (power > 0n) base = base.multiply(base);
            }
            return result;
        }
        trunc() { return FractionBase.from(BigInt(this.numerator) / BigInt(this.denominator)); }
        floor() {
            const n = BigInt(this.numerator), d = BigInt(this.denominator);
            return FractionBase.from(n / d - (n < 0n && n % d !== 0n ? 1n : 0n));
        }
        ceil() {
            const n = BigInt(this.numerator), d = BigInt(this.denominator);
            return FractionBase.from(n / d + (n > 0n && n % d !== 0n ? 1n : 0n));
        }
        round() { return this.add(new Fraction(1, 2)).floor(); }
        sqrt() {
            const root = value => {
                if (value < 0n) throw new RangeError(`Cannot take the square root of a negative Fraction.`);
                if (value < 2n) return value;
                let current = 1n << BigInt(Math.ceil(value.toString(2).length / 2));
                while (true) {
                    const next = (current + value / current) >> 1n;
                    if (next >= current) break;
                    current = next;
                }
                if (current * current !== value)
                    throw new RangeError(`Square root is not an exact Fraction; convert explicitly for an approximate result.`);
                return current;
            };
            return new BigFraction(root(BigInt(this.numerator)), root(BigInt(this.denominator))).compact();
        }

        equals(other) { return this.compareTo(other) === 0; }
        get clone() { return this; }
        freeze() { return this; }
        toString() { return this._format(); }
        toJSON() { return this.toString(); }
        [Symbol.toPrimitive](hint) {
            if (hint === `string`)
                return this.toString();

            throw new TypeError(`Fraction arithmetic requires explicit methods or toNumber().`);
        }
    }

    //#endregion Fraction base

    //#region Number-backed fraction

    let Fraction = class Fraction extends FractionBase {
        constructor(numerator = 0, denominator = 1, reduced = null) {
            super();

            if (reduced !== fractionReduced) {
                numerator = fractionInteger(numerator);
                denominator = fractionInteger(denominator);
                if (denominator === 0)
                    throw new RangeError(`Fraction denominator cannot be zero.`);
            }

            if (reduced !== fractionReduced && denominator !== 1) {
                const divisor = fractionGcd(numerator, denominator);
                numerator /= divisor;
                denominator /= divisor;
            }

            if (denominator < 0) {
                numerator = -numerator;
                denominator = -denominator;
            }

            this._numerator = numerator === 0 ? 0 : numerator;
            this._denominator = denominator;
            Object.freeze(this);
        }

        get numerator() { return this._numerator; }
        get denominator() { return this._denominator; }
        get isZero() { return this._numerator === 0; }
        toNumber() { return this._numerator / this._denominator; }
        toBigFraction() { return new BigFraction(BigInt(this._numerator), BigInt(this._denominator), fractionReduced); }
        compact() { return this; }
        negative() { return new Fraction(-this._numerator, this._denominator); }
        abs() { return this._numerator < 0 ? this.negative() : this; }
        inverse() { return new Fraction(this._denominator, this._numerator); }
        _format() { return this._denominator === 1 ? String(this._numerator) : `${this._numerator}/${this._denominator}`; }

        _calculate(other, operation) {
            if (other instanceof BigFraction)
                return this.toBigFraction()._calculate(other, operation);

            const parts = fractionCalculate(this._numerator, this._denominator, other.numerator, other.denominator, operation);
            if (parts !== null)
                return new Fraction(parts[0], parts[1], fractionReduced);

            //Retry using the original exact operands, not the unsafe Number result.
            return this.toBigFraction()._calculate(other, operation).compact();
        }
        compareTo(other) {
            other = FractionBase.from(other);
            if (other instanceof BigFraction)
                return -other.compareTo(this) || 0;

            if (this._denominator === other.denominator)
                return Math.sign(this._numerator - other.numerator);

            const left = this._numerator * other.denominator;
            const right = other.numerator * this._denominator;
            if (Number.isSafeInteger(left) && Number.isSafeInteger(right))
                return left < right ? -1 : left > right ? 1 : 0;

            return this.toBigFraction().compareTo(other);
        }
    }

    //#endregion Number-backed fraction

    //#region BigInt-backed fraction

    let BigFraction = class BigFraction extends FractionBase {
        constructor(numerator = 0n, denominator = 1n, reduced = null) {
            super();

            if (reduced !== fractionReduced) {
                numerator = fractionBigInteger(numerator);
                denominator = fractionBigInteger(denominator);
                if (denominator === 0n)
                    throw new RangeError(`Fraction denominator cannot be zero.`);
            }

            if (reduced !== fractionReduced && denominator !== 1n) {
                const divisor = fractionBigGcd(numerator, denominator);
                numerator /= divisor;
                denominator /= divisor;
            }

            if (denominator < 0n) {
                numerator = -numerator;
                denominator = -denominator;
            }

            this._numerator = numerator;
            this._denominator = denominator;
            Object.freeze(this);
        }

        static from(value) {
            if (value instanceof BigFraction)
                return value;

            if (value instanceof Fraction)
                return value.toBigFraction();

            if (typeof value === `bigint` || Number.isInteger(value))
                return new BigFraction(value);

            if (typeof value === `string`)
                return BigFraction.parse(value);

            if (typeof value !== `number` || !Number.isFinite(value))
                throw new TypeError(`Expected a finite number, bigint, fraction, or numeric string.`);

            return BigFraction.parse(String(value));
        }
        static parse(source) {
            return fractionParseBig(source);
        }
        get numerator() { return this._numerator; }
        get denominator() { return this._denominator; }
        get isZero() { return this._numerator === 0n; }
        toNumber() { return fractionBigToNumber(this._numerator, this._denominator); }
        toBigFraction() { return this; }
        compact() {
            if (fractionFitsNumber(this._numerator) && fractionFitsNumber(this._denominator))
                return new Fraction(Number(this._numerator), Number(this._denominator), fractionReduced);

            return this;
        }
        negative() { return new BigFraction(-this._numerator, this._denominator); }
        abs() { return this._numerator < 0n ? this.negative() : this; }
        inverse() { return new BigFraction(this._denominator, this._numerator); }
        _format() { return this._denominator === 1n ? String(this._numerator) : `${this._numerator}/${this._denominator}`; }

        _calculate(other, operation) {
            const parts = fractionBigCalculate(this._numerator, this._denominator, BigInt(other.numerator), BigInt(other.denominator), operation);
            return new BigFraction(parts[0], parts[1], fractionReduced);
        }
        compareTo(other) {
            other = FractionBase.from(other);
            const left = this._numerator * BigInt(other.denominator);
            const right = BigInt(other.numerator) * this._denominator;
            return left < right ? -1 : left > right ? 1 : 0;
        }
    }

    //#endregion BigInt-backed fraction


    let Color = class Color {
        //#region Construction and channels

        constructor(r = 0, g = 0, b = 0, a = 255) {
            this._uint = Color._pack(r, g, b, a);
        }
        static _channel(value) {
            if (typeof value !== `number` || !Number.isFinite(value) || value < 0 || value > 255)
                throw new RangeError(`Color channels must be finite Numbers from 0 to 255.`);

            return Math.round(value);
        }
        static _pack(r, g, b, a) {
            return ((Color._channel(r) << 24) | (Color._channel(g) << 16) | (Color._channel(b) << 8) | Color._channel(a)) >>> 0;
        }
        static fromRGBA(r, g, b, a = 255) { return new Color(r, g, b, a); }
        static fromUInt(value) {
            if (!Number.isInteger(value) || value < 0 || value > 0xFFFFFFFF)
                throw new RangeError(`Packed color must be an unsigned 32-bit integer.`);

            const color = new Color();
            color._uint = value;
            return color;
        }
        _assertMutable() {
            if (Object.isFrozen(this))
                throw new Error(`Cannot mutate a frozen Color. Clone it first.`);
        }
        get uint() { return this._uint; }
        set uint(value) {
            this._assertMutable();
            this._uint = Color.fromUInt(value)._uint;
        }
        get r() { return this._uint >>> 24; }
        set r(value) {
            this._assertMutable();
            this._uint = ((Color._channel(value) << 24) | (this._uint & 0x00FFFFFF)) >>> 0;
        }
        get g() { return (this._uint >>> 16) & 255; }
        set g(value) {
            this._assertMutable();
            this._uint = ((Color._channel(value) << 16) | (this._uint & 0xFF00FFFF)) >>> 0;
        }
        get b() { return (this._uint >>> 8) & 255; }
        set b(value) {
            this._assertMutable();
            this._uint = ((Color._channel(value) << 8) | (this._uint & 0xFFFF00FF)) >>> 0;
        }
        get a() { return this._uint & 255; }
        set a(value) {
            this._assertMutable();
            this._uint = (Color._channel(value) | (this._uint & 0xFFFFFF00)) >>> 0;
        }
        get clone() { return Color.fromUInt(this._uint); }
        get isFrozen() { return Object.isFrozen(this); }
        freeze() { return Object.freeze(this); }
        set(other) {
            this._assertMutable();
            if (!(other instanceof Color))
                throw new TypeError(`Expected a Color.`);

            this._uint = other._uint;
            return this;
        }
        equals(other) { return other instanceof Color && this._uint === other._uint; }
        notEquals(other) { return !this.equals(other); }

        //#endregion Construction and channels

        //#region Display and transformations

        get cssString() { return `rgba(${this.r}, ${this.g}, ${this.b}, ${this.a / 255})`; }
        get hexString() { return `#${this._uint.toString(16).padStart(8, `0`)}`; }
        toString() { return this.cssString; }
        static parse(text) {
            if (typeof text !== `string`)
                throw new TypeError(`Color text must be a string.`);

            text = text.trim();
            if (/^#[0-9a-f]{6}(?:[0-9a-f]{2})?$/i.test(text))
                return Color.fromUInt(Number.parseInt(text.length === 7 ? `${text.slice(1)}ff` : text.slice(1), 16));

            if (/^#[0-9a-f]{3,4}$/i.test(text)) {
                const expanded = [...text.slice(1)].map(character => `${character}${character}`).join(``);
                return Color.parse(`#${expanded}`);
            }

            const match = /^(rgb|rgba)\(\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)(?:\s*,\s*(\d*\.?\d+))?\s*\)$/i.exec(text);
            if (match === null || (match[1].toLowerCase() === `rgba`) !== (match[5] !== undefined))
                throw new SyntaxError(`Invalid color: ${text}`);

            const alpha = match[5] === undefined ? 1 : Number(match[5]);
            if (alpha < 0 || alpha > 1)
                throw new RangeError(`CSS alpha must be from 0 to 1.`);

            return new Color(Number(match[2]), Number(match[3]), Number(match[4]), alpha * 255);
        }
        static parseUInt(text) { return Color.parse(text).uint; }
        blend(other, ratio) {
            if (!(other instanceof Color))
                throw new TypeError(`Expected a Color.`);

            if (typeof ratio !== `number` || !Number.isFinite(ratio) || ratio < 0 || ratio > 1)
                throw new RangeError(`Blend ratio must be from 0 to 1.`);

            const inverse = 1 - ratio;
            return new Color(this.r * inverse + other.r * ratio, this.g * inverse + other.g * ratio, this.b * inverse + other.b * ratio, this.a * inverse + other.a * ratio);
        }
        changeAlpha(alpha) { return new Color(this.r, this.g, this.b, alpha); }
        dim(amount = 0.5) {
            if (typeof amount !== `number` || !Number.isFinite(amount) || amount < 0 || amount > 1)
                throw new RangeError(`Dim amount must be from 0 to 1.`);

            return new Color(this.r * (1 - amount), this.g * (1 - amount), this.b * (1 - amount), this.a);
        }

        //#endregion Display and transformations
    };

    let Point = class Point {
        constructor(x = 0, y = 0) {
            Point._validate(x, y);
            this._x = x;
            this._y = y;
        }
        static _validate(x, y) {
            if (typeof x !== `number` || !Number.isFinite(x) || typeof y !== `number` || !Number.isFinite(y))
                throw new TypeError(`Point coordinates must be finite Numbers.`);
        }
        _assertMutable() {
            if (Object.isFrozen(this))
                throw new Error(`Cannot mutate a frozen Point. Clone it first.`);
        }
        get x() { return this._x; }
        set x(value) {
            this._assertMutable();
            Point._validate(value, this._y);
            this._x = value;
        }
        get y() { return this._y; }
        set y(value) {
            this._assertMutable();
            Point._validate(this._x, value);
            this._y = value;
        }
        get clone() { return new Point(this._x, this._y); }
        get isFrozen() { return Object.isFrozen(this); }
        freeze() { return Object.freeze(this); }
        set(x, y) {
            this._assertMutable();
            if (x instanceof Point) {
                y = x.y;
                x = x.x;
            }

            Point._validate(x, y);
            this._x = x;
            this._y = y;
            return this;
        }
        equals(other) { return other instanceof Point && this._x === other._x && this._y === other._y; }
        notEquals(other) { return !this.equals(other); }
        distanceTo(other) {
            if (!(other instanceof Point))
                throw new TypeError(`Expected a Point.`);

            return Math.hypot(this._x - other._x, this._y - other._y);
        }
    };

    const variableTypeDescriptors = new WeakMap();
    const createVariableType = (name, normalize) => {
        const type = Object.freeze({ name });
        variableTypeDescriptors.set(type, normalize);
        return type;
    };

    const VariableType = Object.freeze({
        INTEGER: `integer`,
        NUMBER: `number`,
        FRACTION: `fraction`,
        BIG_NUMBER: `bigNumber`,
        BOOLEAN: `boolean`,
        STRING: `string`,
        COLOR: `color`,
        POINT: `point`,
        ARRAY: `array`,
        RECORD: `record`,
        NULL: `null`,
        UNDEFINED: `undefined`,
        reference(constructor) {
            if (typeof constructor !== `function` || !constructor.prototype || constructor === Object || constructor === Array)
                throw new TypeError(`A reference type requires a specific class constructor.`);

            return createVariableType(constructor.name, value => {
                if (!(value instanceof constructor))
                    throw new TypeError(`Expected an instance of ${constructor.name}.`);

                return value;
            });
        },
        nullable(type) {
            requireVariableType(type);
            return createVariableType(`nullable(${variableTypeName(type)})`, value => value === null ? null : normalizeVariableValue(type, value));
        },
        optional(type) {
            requireVariableType(type);
            return createVariableType(`optional(${variableTypeName(type)})`, value => value === undefined ? undefined : normalizeVariableValue(type, value));
        },
        arrayOf(type) {
            requireVariableType(type);
            return createVariableType(`arrayOf(${variableTypeName(type)})`, value => {
                if (!Array.isArray(value))
                    throw new TypeError(`Expected an Array.`);

                //Validate every member, including holes. Publish a shallow immutable
                //array so later direct writes cannot bypass the element contract.
                return Object.freeze(Array.from(value, item => protectCalculatedValue(normalizeVariableValue(type, item))));
            });
        }
    });

    //#region Type contracts

    const variableTypeNormalizers = new Map([
        [VariableType.INTEGER, value => {
            if (!Number.isSafeInteger(value))
                throw new TypeError(`Expected a safe integer Number.`);

            return value;
        }],
        [VariableType.NUMBER, value => {
            if (!Number.isFinite(value))
                throw new TypeError(`Expected a finite Number.`);

            return value;
        }],
        [VariableType.FRACTION, value => {
            if (value instanceof FractionBase)
                return value;

            if (Number.isSafeInteger(value) || typeof value === `bigint`)
                return FractionBase.from(value);

            throw new TypeError(`Expected a Fraction, BigFraction, safe integer or BigInt. Explicitly parse non-integer inputs.`);
        }],
        [VariableType.BIG_NUMBER, value => BigNumber.from(value)],
        [VariableType.BOOLEAN, value => {
            if (typeof value !== `boolean`)
                throw new TypeError(`Expected a Boolean.`);

            return value;
        }],
        [VariableType.STRING, value => {
            if (typeof value !== `string`)
                throw new TypeError(`Expected a String.`);

            return value;
        }],
        [VariableType.COLOR, value => {
            if (!(value instanceof Color))
                throw new TypeError(`Expected a Color.`);

            return value;
        }],
        [VariableType.POINT, value => {
            if (!(value instanceof Point))
                throw new TypeError(`Expected a Point.`);

            return value;
        }],
        [VariableType.ARRAY, value => {
            if (!Array.isArray(value))
                throw new TypeError(`Expected an Array.`);

            return value;
        }],
        [VariableType.RECORD, value => {
            if (value === null || typeof value !== `object` || Array.isArray(value))
                throw new TypeError(`Expected a plain record.`);

            const prototype = Object.getPrototypeOf(value);
            if (prototype !== null && Object.getPrototypeOf(prototype) !== null)
                throw new TypeError(`Expected a plain record.`);

            return value;
        }],
        [VariableType.NULL, value => {
            if (value !== null)
                throw new TypeError(`Expected null.`);

            return value;
        }],
        [VariableType.UNDEFINED, value => {
            if (value !== undefined)
                throw new TypeError(`Expected undefined.`);

            return value;
        }]
    ]);

    const variableTypeName = type => typeof type === `string` ? type : type?.name ?? `undeclared`;
    const requireVariableType = type => {
        if (!variableTypeNormalizers.has(type) && !variableTypeDescriptors.has(type))
            throw new TypeError(`A declared variable type is required; received ${variableTypeName(type)}.`);

        return type;
    };
    const resolveVariableType = (options, declaredType) => {
        if (options === undefined)
            return requireVariableType(declaredType);

        if (options === null || typeof options !== `object` || Array.isArray(options) || Reflect.ownKeys(options).length !== 1 || !Object.hasOwn(options, `type`))
            throw new TypeError(`Expected a { type } option. Dependent variables discover their inputs automatically.`);

        requireVariableType(options.type);
        if (declaredType !== undefined && options.type !== declaredType)
            throw new TypeError(`Cannot override the declared ${variableTypeName(declaredType)} variable type.`);

        return options.type;
    };
    const normalizeVariableValue = (type, value) => (variableTypeNormalizers.get(type) ?? variableTypeDescriptors.get(type))(value);

    //#endregion Type contracts

    let currentCalculation = null;

    let VariableBase = class VariableBase {
        constructor(name, options) {
            if (new.target === VariableBase)
                throw new Error(`VariableBase is an abstract class.`);

            if (typeof name !== `string` || name === `` || /\s/.test(name))
                throw new Error(`Variable name must be a non-empty string without whitespace.`);

            Object.defineProperty(this, `_valueType`, { value: resolveVariableType(options, new.target._declaredValueType) });
            this.name = name;
            this._dependentVariables = null;
            this._changeCallbacks = null;
            this._isNotifying = false;
            this._consequenceDemand = 0;
        }

        get valueType() { return this._valueType; }
        get value() {
            throw new Error(`${this.constructor.name} must implement the value getter.`);
        }
        valueOf() {
            return this.value;
        }

        //#region Dependencies

        //Stored variables do not need to link or unlink any inputs.
        _linkIfNeeded() {
        }
        _unlinkIfUnused() {
        }
        _addDependentVariable(dependentVariable) {
            if (this._dependentVariables === null) {
                this._linkIfNeeded();
                this._dependentVariables = new Set();
            }

            if (this._dependentVariables.has(dependentVariable)) return;
            this._dependentVariables.add(dependentVariable);
            if (dependentVariable._consequenceDemand > 0) this._addConsequenceDemand();
        }
        _removeDependentVariable(dependentVariable) {
            if (this._dependentVariables === null || !this._dependentVariables.delete(dependentVariable))
                throw new Error(`Dependent variable not registered with ${this.name}.`);

            if (dependentVariable._consequenceDemand > 0) this._removeConsequenceDemand();

            if (this._dependentVariables.size === 0) {
                this._dependentVariables = null;
                this._unlinkIfUnused();
            }
        }
        _invalidateDependentVariables() {
            if (this._dependentVariables === null)
                return;

            for (const dependentVariable of this._dependentVariables) {
                dependentVariable._invalidateCachedValue();
            }
        }
        _addConsequenceDemand() {
            if (this._consequenceDemand++ !== 0) return;
            if (this._mutationOwner) this._mutationOwner._consequenceDemand++;
            if (this._inputVariables !== null && this._inputVariables !== undefined)
                for (const input of this._inputVariables) input._addConsequenceDemand();
        }
        _removeConsequenceDemand() {
            if (--this._consequenceDemand !== 0) return;
            if (this._mutationOwner) this._mutationOwner._consequenceDemand--;
            if (this._inputVariables !== null && this._inputVariables !== undefined)
                for (const input of this._inputVariables) input._removeConsequenceDemand();
        }

        //#endregion Dependencies

        //#region Change subscriptions

        subscribe = (callback) => {
            if (currentCalculation !== null)
                throw new Error(`Cannot change registrations during a calculation.`);

            assertOutsideStateTransaction(`Variable subscription`);
            if (typeof callback !== `function`)
                throw new Error(`Callback must be a function.`);

            if (this._isNotifying)
                throw new Error(`Cannot add callbacks while notifying ${this.name}.`);

            if (this._changeCallbacks === null) {
                this._linkIfNeeded();
                this._changeCallbacks = new Map();
            }

            const existing = this._changeCallbacks.get(callback);
            if (existing !== undefined)
                return existing;

            //A stale handle must not remove a later registration of the same function.
            const dispose = () => {
                if (this._changeCallbacks?.get(callback) !== dispose)
                    return false;

                return this.unsubscribe(callback);
            };
            dispose.dispose = dispose;
            this._changeCallbacks.set(callback, dispose);
            return dispose;
        }
        unsubscribe = (callback) => {
            if (currentCalculation !== null)
                throw new Error(`Cannot change registrations during a calculation.`);

            assertOutsideStateTransaction(`Variable subscription`);
            if (typeof callback !== `function`)
                throw new Error(`Callback must be a function.`);

            if (this._changeCallbacks === null)
                return false;

            const removed = this._changeCallbacks.delete(callback);
            if (removed)
                cancelVariableChange(this, callback);

            if (this._changeCallbacks.size === 0) {
                this._changeCallbacks = null;
                this._unlinkIfUnused();
            }

            return removed;
        }

        //#endregion Change subscriptions
    }


    //#region Notification scheduling

    const pendingChangeCallbacks = new Map();
    let notificationPauseCount = 0;
    let isDispatchingChanges = false;
    const maxCallbackCallsPerDispatch = 1000;

    //Queue registrations, not just variables. Shared callbacks run once while pending;
    //removal cancels only the registration belonging to the variable being removed.
    const queueVariableChanges = (variable) => {
        for (const callback of variable._changeCallbacks.keys()) {
            let variables = pendingChangeCallbacks.get(callback);
            if (variables === undefined) {
                variables = new Set();
                pendingChangeCallbacks.set(callback, variables);
            }

            variables.add(variable);
        }
    };
    const cancelVariableChange = (variable, callback) => {
        const variables = pendingChangeCallbacks.get(callback);
        if (variables === undefined)
            return;

        variables.delete(variable);
        if (variables.size === 0)
            pendingChangeCallbacks.delete(callback);
    };
    const dispatchVariableChanges = () => {
        if (notificationPauseCount !== 0 || isDispatchingChanges || pendingChangeCallbacks.size === 0)
            return;

        isDispatchingChanges = true;
        const callCounts = new Map();
        const errors = [];
        try {
            //Map iteration follows insertion order, including work appended by callbacks.
            //Delete before executing: later invalidations may legitimately enqueue it again.
            for (const [callback, variables] of pendingChangeCallbacks) {
                if (notificationPauseCount !== 0)
                    break;

                pendingChangeCallbacks.delete(callback);
                const count = (callCounts.get(callback) ?? 0) + 1;
                if (count > maxCallbackCallsPerDispatch) {
                    if (count === maxCallbackCallsPerDispatch + 1) {
                        errors.push(new Error(`Change callback exceeded ${maxCallbackCallsPerDispatch} calls in one dispatch. Possible feedback loop.`));
                        callCounts.set(callback, count);
                    }

                    continue;
                }

                callCounts.set(callback, count);
                for (const variable of variables) {
                    variable._isNotifying = true;
                }

                try {
                    callback();
                }
                catch (error) {
                    //A failed callback must not prevent other pending state updates.
                    errors.push(error);
                }
                finally {
                    for (const variable of variables) {
                        variable._isNotifying = false;
                    }
                }
            }
        }
        finally {
            isDispatchingChanges = false;
        }

        if (errors.length === 1)
            throw errors[0];

        if (errors.length > 1)
            throw new AggregateError(errors, `Multiple change callbacks failed.`);
    };

    //#endregion Notification scheduling

    //#region Pausing and batching

    //Each pause owns an independent, single-use resume function. Only the final
    //resume drains pending work; invalidation is never paused.
    const pauseNotifications = () => {
        if (currentCalculation !== null)
            throw new Error(`Cannot pause notifications during a calculation.`);

        notificationPauseCount++;
        let resumed = false;
        return () => {
            if (currentCalculation !== null)
                throw new Error(`Cannot resume notifications during a calculation.`);

            if (resumed)
                throw new Error(`Notifications have already been resumed for this pause.`);

            resumed = true;
            notificationPauseCount--;
            dispatchVariableChanges();
        };
    };
    const batch = (callback) => {
        if (typeof callback !== `function`)
            throw new Error(`Batch callback must be a function.`);

        const resume = pauseNotifications();
        let result;
        let failed = false;
        let failure;
        try {
            result = callback();
            if (result !== null && (typeof result === `object` || typeof result === `function`) && typeof result.then === `function`)
                throw new Error(`Batches must be synchronous.`);
        }
        catch (error) {
            failed = true;
            failure = error;
        }

        //Batches coalesce notifications, not writes. Even when the body fails,
        //release its pause and report both errors if dispatch also fails.
        try {
            resume();
        }
        catch (error) {
            if (failed)
                throw new AggregateError([failure, error], `Batch and change callback failed.`);

            throw error;
        }

        if (failed)
            throw failure;

        return result;
    };

    //#endregion Pausing and batching

    let Variable = class Variable extends VariableBase {
        constructor(name, defaultValue, options) {
            const snapshot = options?.snapshot;
            if (options !== null && typeof options === `object` && Object.hasOwn(options, `snapshot`)) {
                const { snapshot: _snapshot, ...remaining } = options;
                options = Reflect.ownKeys(remaining).length === 0 ? undefined : remaining;
            }

            super(name, options);

            this._defaultValue = protectCalculatedValue(normalizeVariableValue(this.valueType, defaultValue));
            this._value = this._defaultValue;
            registerSnapshotOption(this, snapshot);
        }

        get value() {
            if (currentCalculation !== null)
                currentCalculation._registerInputVariable(this);

            return this._value;
        }
        set value(newValue) {
            if (currentCalculation !== null)
                throw new Error(`Cannot mutate variables during a calculation.`);

            newValue = protectCalculatedValue(normalizeVariableValue(this.valueType, newValue));
            if (this._value === newValue || equalOwnedValues(this._value, newValue))
                return;

            this._publishValue(newValue);
        }
        _publishValue(newValue) {
            if (currentCalculation !== null)
                throw new Error(`Cannot mutate variables during a calculation.`);

            if (this._isNotifying)
                throw new Error(`Cannot recursively change ${this.name}.`);

            if (needsMutationTransaction(this))
                return transaction(() => this._publishValue(newValue), { record: false }).result;

            if (!this._collectionRevision && needsStateJournal(this)) {
                const previous = this._value;
                recordStateChange(this, () => this._publishValue(previous), () => this._publishValue(newValue),
                    { kind: `variable`, source: this, before: previous, after: newValue });
            }

            this._value = newValue;
            markStateMutation(this);
            markSnapshotBindings(this);
            if (this._changeCallbacks !== null)
                queueVariableChanges(this);

            if (this._dependentVariables !== null)
                this._invalidateDependentVariables();

            publishStateMutation(this);

            if (pendingChangeCallbacks.size !== 0)
                dispatchVariableChanges();
        }

        reset = () => {
            this.value = this._defaultValue;
        }
    }


    //Only equation reads and registered manual variables can use this internal read path.
    const readDependentValue = Symbol(`readDependentValue`);

    let DependentVariable = class DependentVariable extends VariableBase {
        constructor(name, calculateValue, options) {
            if (arguments.length > 3)
                throw new Error(`DependentVariable discovers its inputs automatically.`);

            super(name, options);

            if (typeof calculateValue !== `function`)
                throw new Error(`calculateValue must be a function.`);

            this._calculateValue = calculateValue;
            this._value = undefined;
            this._isValid = false;
            this._rearmedAfterRollback = false;
            this._isLinked = false;
            this._isCalculating = false;
            this._calculationFailed = false;
            this._manualVariables = null;

            this._inputVariables = null;
            this._inputReadOrder = null;
            this._inputReadIndex = 0;
            this._nextInputVariables = null;
            this._nextInputReadOrder = null;
            this._scratchInputVariables = null;
            this._scratchInputReadOrder = null;
        }

        //#region Value

        get value() {
            if (currentCalculation === null)
                throw new Error(`Direct dependent-variable read is not allowed: ${this.name}.`);

            if (this._isCalculating) {
                currentCalculation._calculationFailed = true;
                throw new Error(`Circular calculation: ${this.name}.`);
            }

            //Register and link the input before evaluating it, even if its value is cached.
            currentCalculation._registerInputVariable(this);
            return this[readDependentValue]();
        }
        [readDependentValue]() {
            if (!this._isLinked)
                throw new Error(`Cannot read unlinked dependent variable ${this.name}.`);

            if (!this._isValid)
                this._calculate();

            return this._value;
        }
        //Keep invalidation lazy: stop at an already-invalid value, and calculate only on demand.
        //The archived FIFO observer can prune unchanged results (86.598 -> 0.662 us/write in a
        //stable 1,000-dependent benchmark), but costs more when results change (12.383 -> 22.434
        //us/write with 128 dependents). It requires observation tracking and safe input settlement;
        //plain FIFO can read stale inputs, and corrected FIFO still has notification-policy gaps.
        //See testing/propagationArchive/README.md for the runnable code, tests and full measurements.
        _invalidateCachedValue() {
            if (!this._isValid && !this._rearmedAfterRollback)
                return;

            this._isValid = false;
            this._rearmedAfterRollback = false;
            //A successful rollback discards tentative notifications, not the
            //invalid caches. Remember affected paths so the next real write can
            //notify them again without eagerly recalculating the graph.
            currentStateTransaction?.invalidated.add(this);
            if (this._changeCallbacks !== null)
                queueVariableChanges(this);

            this._invalidateDependentVariables();
            this._consequenceReaction?._invalidated();
        }

        //#endregion Value

        //#region Calculation replacement

        static empty(name, options) {
            return new this(name, () => {
                throw new Error(`No calculation has been assigned to ${name}.`);
            }, options);
        }
        replaceCalculation = (calculateValue) => {
            if (currentCalculation !== null)
                throw new Error(`Cannot replace calculations during a calculation.`);

            if (typeof calculateValue !== `function`)
                throw new Error(`calculateValue must be a function.`);

            if (this._isNotifying)
                throw new Error(`Cannot recursively change ${this.name}.`);

            if (needsMutationTransaction(this))
                return transaction(() => this.replaceCalculation(calculateValue), { record: false }).result;

            if (needsStateJournal(this)) {
                const previous = this._calculateValue;
                recordStateChange(this, () => this.replaceCalculation(previous), () => this.replaceCalculation(calculateValue),
                    { kind: `calculation`, source: this });
            }

            this._calculateValue = calculateValue;
            this._invalidateCachedValue();
            this._value = undefined;
            this._releaseInputs();
            markStateMutation(this);
            dispatchVariableChanges();
            return this;
        }
        _releaseInputs() {
            if (this._inputVariables !== null) {
                for (const inputVariable of this._inputVariables) {
                    inputVariable._removeDependentVariable(this);
                }
            }

            this._inputVariables = null;
            this._inputReadOrder = null;
            this._scratchInputVariables = null;
            this._scratchInputReadOrder = null;
        }

        //#endregion Calculation replacement

        //#region Calculation

        _calculate() {
            if (this._isCalculating)
                throw new Error(`Circular calculation: ${this.name}.`);

            const previousCalculation = currentCalculation;
            this._isCalculating = true;
            this._calculationFailed = false;
            this._inputReadIndex = 0;
            currentCalculation = this;
            let succeeded = false;
            //User calculations can throw; restore the context and undo tentative edges on failure.
            try {
                const result = this._calculateValue();
                if (result !== null && (typeof result === `object` || typeof result === `function`) && typeof result.then === `function`)
                    throw new Error(`Calculations must be synchronous.`);

                if (this._calculationFailed)
                    throw new Error(`An input calculation failed while calculating ${this.name}.`);

                const publishedValue = protectCalculatedValue(normalizeVariableValue(this.valueType, result));

                //A shorter matching read sequence also changes the inputs.
                if (this._nextInputVariables === null && this._inputReadIndex !== (this._inputReadOrder?.length ?? 0))
                    this._startDiscoveringInputs();

                if (this._nextInputVariables !== null)
                    this._commitInputs();

                //Numeric results are values, never mutable aliases into the cached graph.
                this._value = publishedValue;
                this._isValid = true;
                this._rearmedAfterRollback = false;
                succeeded = true;
            }
            finally {
                currentCalculation = previousCalculation;
                this._isCalculating = false;
                if (!succeeded) {
                    if (previousCalculation !== null)
                        previousCalculation._calculationFailed = true;

                    this._rollbackInputs();
                }

                this._nextInputVariables = null;
                this._nextInputReadOrder = null;
            }
        }

        _registerInputVariable(inputVariable) {
            if (this._nextInputVariables === null) {
                if (this._inputReadOrder !== null && this._inputReadOrder[this._inputReadIndex] === inputVariable) {
                    this._inputReadIndex++;
                    return;
                }

                this._startDiscoveringInputs();
            }

            this._nextInputReadOrder.push(inputVariable);
            if (this._nextInputVariables.has(inputVariable))
                return;

            if (!this._inputVariables?.has(inputVariable))
                inputVariable._addDependentVariable(this);

            this._nextInputVariables.add(inputVariable);
        }
        _startDiscoveringInputs() {
            this._nextInputVariables = this._scratchInputVariables ?? new Set();
            this._nextInputReadOrder = this._scratchInputReadOrder ?? [];
            for (let i = 0; i < this._inputReadIndex; i++) {
                const inputVariable = this._inputReadOrder[i];
                this._nextInputVariables.add(inputVariable);
                this._nextInputReadOrder.push(inputVariable);
            }
        }
        _commitInputs() {
            const oldInputs = this._inputVariables;
            if (oldInputs !== null) {
                for (const inputVariable of oldInputs) {
                    if (!this._nextInputVariables.has(inputVariable))
                        inputVariable._removeDependentVariable(this);
                }

                oldInputs.clear();
            }

            this._inputVariables = this._nextInputVariables;
            this._scratchInputVariables = oldInputs;
            const oldOrder = this._inputReadOrder;
            if (oldOrder !== null)
                oldOrder.length = 0;

            this._inputReadOrder = this._nextInputReadOrder;
            this._scratchInputReadOrder = oldOrder;
        }
        _rollbackInputs() {
            if (this._nextInputVariables === null)
                return;

            for (const inputVariable of this._nextInputVariables) {
                if (!this._inputVariables?.has(inputVariable))
                    inputVariable._removeDependentVariable(this);
            }

            this._nextInputVariables.clear();
            this._nextInputReadOrder.length = 0;
            this._scratchInputVariables = this._nextInputVariables;
            this._scratchInputReadOrder = this._nextInputReadOrder;
        }

        //#endregion Calculation

        //#region Linking

        get isLinked() {
            return this._isLinked;
        }
        get isNeeded() {
            return this._dependentVariables !== null ||
                this._manualVariables !== null ||
                this._changeCallbacks !== null;
        }
        _linkIfNeeded() {
            //Inputs are discovered on the first read, not at registration time.
            this._isLinked = true;
        }
        _unlinkIfUnused() {
            if (!this._isLinked || this.isNeeded)
                return;

            this._isLinked = false;
            this._isValid = false;
            this._rearmedAfterRollback = false;
            this._value = undefined;
            //Drop references so inactive equations hold no old dependency graph.
            this._releaseInputs();
        }

        //#endregion Linking

        //#region Manual variables

        _registerManualVariable(manualVariable) {
            if (this._manualVariables === null) {
                this._linkIfNeeded();
                this._manualVariables = new Set();
            }

            this._manualVariables.add(manualVariable);
        }
        _unregisterManualVariable(manualVariable) {
            if (this._manualVariables === null || !this._manualVariables.delete(manualVariable))
                throw new Error(`Manual variable not registered with ${this.name}.`);

            if (this._manualVariables.size === 0) {
                this._manualVariables = null;
                this._unlinkIfUnused();
            }
        }

        //#endregion Manual variables
    }


    let ManualVariable = class ManualVariable {
        constructor(variable) {
            if (currentCalculation !== null)
                throw new Error(`Cannot change registrations during a calculation.`);

            if (!(variable instanceof DependentVariable))
                throw new Error(`Expected a DependentVariable.`);

            this._variable = variable;
            variable._registerManualVariable(this);
        }

        get valueType() {
            if (this._variable === null)
                throw new Error(`Cannot read a disposed ManualVariable.`);

            return this._variable.valueType;
        }
        get value() {
            if (this._variable === null)
                throw new Error(`Cannot read a disposed ManualVariable.`);

            if (currentCalculation !== null)
                throw new Error(`ManualVariable reads inside calculations are not allowed.`);

            if (!this._variable._manualVariables?.has(this))
                throw new Error(`Unregistered ManualVariable.`);

            return this._variable[readDependentValue]();
        }
        dispose = () => {
            if (currentCalculation !== null)
                throw new Error(`Cannot change registrations during a calculation.`);

            if (this._variable === null)
                throw new Error(`ManualVariable has already been disposed.`);

            this._variable._unregisterManualVariable(this);
            this._variable = null;
        }
    }

    //#region Value snapshots

    const isLibraryValue = value => value instanceof BigNumber || value instanceof Color || value instanceof Point || value instanceof FractionBase;
    const protectCalculatedValue = value => isLibraryValue(value) && !Object.isFrozen(value) ? value.clone.freeze() : value;

    const cloneOwnedValue = (value, seen = new Map()) => {
        if (typeof value === `function`)
            throw new Error(`ValueVariable snapshots cannot contain functions.`);

        if (value === null || typeof value !== `object`)
            return value;

        if (seen.has(value))
            return seen.get(value);

        if (isLibraryValue(value)) {
            const clone = value.clone;
            seen.set(value, clone);
            return clone;
        }

        const prototype = Object.getPrototypeOf(value);
        if (!Array.isArray(value) && prototype !== null && Object.getPrototypeOf(prototype) !== null)
            throw new Error(`ValueVariable supports plain records, arrays, and library value types.`);

        const result = Array.isArray(value) ? [] : Object.create(prototype);
        seen.set(value, result);
        for (const key of Reflect.ownKeys(value)) {
            if (Array.isArray(value) && key === `length`)
                continue;

            const descriptor = Object.getOwnPropertyDescriptor(value, key);
            if (!Object.hasOwn(descriptor, `value`))
                throw new Error(`ValueVariable snapshots cannot contain accessors.`);

            Object.defineProperty(result, key, {
                value: cloneOwnedValue(descriptor.value, seen),
                enumerable: descriptor.enumerable,
                writable: true,
                configurable: true
            });
        }

        if (Array.isArray(value))
            result.length = value.length;

        return result;
    };
    const freezeOwnedValue = (value, seen = new Set()) => {
        if (value === null || typeof value !== `object` || seen.has(value))
            return value;

        seen.add(value);
        for (const key of Reflect.ownKeys(value)) {
            freezeOwnedValue(value[key], seen);
        }

        return Object.freeze(value);
    };
    const equalOwnedValues = (a, b) => {
        if (a instanceof FractionBase && b instanceof FractionBase)
            return a.equals(b);

        return isLibraryValue(a) && isLibraryValue(b) && a.constructor === b.constructor ? a.equals(b) : Object.is(a, b);
    };

    //#endregion Value snapshots

    let ValueVariable = class ValueVariable extends Variable {
        constructor(name, defaultValue, { type, equals = equalOwnedValues, snapshot } = {}) {
            if (typeof equals !== `function`)
                throw new Error(`equals must be a function.`);

            const declaredType = resolveVariableType(type === undefined ? undefined : { type }, new.target._declaredValueType);
            super(name, defaultValue, { type: declaredType });
            this._defaultValue = freezeOwnedValue(cloneOwnedValue(this._defaultValue));
            this._value = this._defaultValue;
            this._equals = equals;
            this._mutating = false;
            registerSnapshotOption(this, snapshot);
        }

        //#region Published values

        get value() {
            return super.value;
        }
        set value(value) {
            this._assertWritable();
            let snapshot;
            let equal;
            this._mutating = true;
            try {
                snapshot = freezeOwnedValue(cloneOwnedValue(normalizeVariableValue(this.valueType, value)));
                equal = this._equals(this._value, snapshot);
                if (typeof equal !== `boolean`)
                    throw new Error(`Value equality must return a synchronous boolean.`);
            }
            finally {
                this._mutating = false;
            }

            if (!equal && this._value !== snapshot)
                this._publishValue(snapshot);
        }
        _assertWritable() {
            if (currentCalculation !== null)
                throw new Error(`Cannot mutate variables during a calculation.`);

            if (this._isNotifying || this._mutating)
                throw new Error(`Cannot recursively change ${this.name}.`);
        }
        mutate = (callback) => {
            this._assertWritable();
            if (typeof callback !== `function`)
                throw new Error(`Mutation callback must be a function.`);

            const draft = cloneOwnedValue(this._value);
            this._mutating = true;
            try {
                const result = callback(draft);
                if (result !== null && (typeof result === `object` || typeof result === `function`) && typeof result.then === `function`)
                    throw new Error(`Value mutations must be synchronous.`);
            }
            finally {
                this._mutating = false;
            }

            //Clone at publication: a captured draft must not mutate the published value later.
            this.value = draft;
            return this._value;
        }

        //#endregion Published values
    };

    let BigNumberVariable = class BigNumberVariable extends ValueVariable {
        static get _declaredValueType() { return VariableType.BIG_NUMBER; }
        constructor(name, value = 0, options) {
            super(name, value, options);
        }
    };
    let ColorVariable = class ColorVariable extends ValueVariable {
        static get _declaredValueType() { return VariableType.COLOR; }
    };
    let PointVariable = class PointVariable extends ValueVariable {
        static get _declaredValueType() { return VariableType.POINT; }
    };

    //#region Stored primitive and immutable values

    let IntegerVariable = class IntegerVariable extends Variable {
        static get _declaredValueType() { return VariableType.INTEGER; }
    };
    let NumberVariable = class NumberVariable extends Variable {
        static get _declaredValueType() { return VariableType.NUMBER; }
    };
    let FractionVariable = class FractionVariable extends Variable {
        static get _declaredValueType() { return VariableType.FRACTION; }
    };
    let BooleanVariable = class BooleanVariable extends Variable {
        static get _declaredValueType() { return VariableType.BOOLEAN; }
    };
    let StringVariable = class StringVariable extends Variable {
        static get _declaredValueType() { return VariableType.STRING; }
    };

    //#endregion Stored primitive and immutable values

    //#region Calculated values

    let IntegerDependentVariable = class IntegerDependentVariable extends DependentVariable {
        static get _declaredValueType() { return VariableType.INTEGER; }
    };
    let NumberDependentVariable = class NumberDependentVariable extends DependentVariable {
        static get _declaredValueType() { return VariableType.NUMBER; }
    };
    let FractionDependentVariable = class FractionDependentVariable extends DependentVariable {
        static get _declaredValueType() { return VariableType.FRACTION; }
    };
    let BigNumberDependentVariable = class BigNumberDependentVariable extends DependentVariable {
        static get _declaredValueType() { return VariableType.BIG_NUMBER; }
    };
    let BooleanDependentVariable = class BooleanDependentVariable extends DependentVariable {
        static get _declaredValueType() { return VariableType.BOOLEAN; }
    };
    let StringDependentVariable = class StringDependentVariable extends DependentVariable {
        static get _declaredValueType() { return VariableType.STRING; }
    };
    let ColorDependentVariable = class ColorDependentVariable extends DependentVariable {
        static get _declaredValueType() { return VariableType.COLOR; }
    };
    let PointDependentVariable = class PointDependentVariable extends DependentVariable {
        static get _declaredValueType() { return VariableType.POINT; }
    };

    //#endregion Calculated values

    const throwActionErrors = (errors, message) => {
        if (errors.length === 1)
            throw errors[0];

        if (errors.length > 1)
            throw new AggregateError(errors, message);
    };

    let Action = class Action {
        constructor(name, { unique = false, once = false, maxEventsPerCall = 1000 } = {}) {
            if (typeof name !== `string` || name.trim() === ``)
                throw new Error(`Action name must be a non-empty string.`);

            if (!Number.isSafeInteger(maxEventsPerCall) || maxEventsPerCall < 1)
                throw new Error(`maxEventsPerCall must be a positive integer.`);

            this.name = name;
            this._unique = unique;
            this._once = once;
            this._maxEventsPerCall = maxEventsPerCall;
            this._entries = new Set();
            this._events = [];
            this._calling = false;
            this._disposed = false;
        }

        //#region Registrations

        _assertUsable() {
            if (currentCalculation !== null)
                throw new Error(`Cannot change or call actions during a calculation.`);

            if (this._disposed)
                throw new Error(`Action ${this.name} is disposed.`);
        }
        add = (callback, { once = this._once } = {}) => {
            this._assertUsable();
            assertOutsideStateTransaction(`Action registration`);
            if (typeof callback !== `function`)
                throw new Error(`Callback must be a function.`);

            if (typeof once !== `boolean`)
                throw new Error(`once must be a boolean.`);

            if (this._unique) {
                for (const entry of this._entries) {
                    if (entry.callback === callback)
                        return entry.dispose;
                }
            }

            const entry = { callback, once, dispose: null };
            const dispose = () => {
                if (currentCalculation !== null)
                    throw new Error(`Cannot change actions during a calculation.`);

                assertOutsideStateTransaction(`Action registration`);
                return this._entries.delete(entry);
            };
            dispose.dispose = dispose;
            entry.dispose = dispose;
            this._entries.add(entry);
            return dispose;
        }
        subscribe = (callback, options) => this.add(callback, options);
        remove = (callback) => {
            this._assertUsable();
            assertOutsideStateTransaction(`Action registration`);
            for (const entry of this._entries) {
                if (entry.callback === callback)
                    return this._entries.delete(entry);
            }

            return false;
        }
        removeAll = (callback) => {
            this._assertUsable();
            assertOutsideStateTransaction(`Action registration`);
            let count = 0;
            for (const entry of this._entries) {
                if (entry.callback === callback) {
                    this._entries.delete(entry);
                    count++;
                }
            }

            return count;
        }
        has = (callback) => {
            for (const entry of this._entries) {
                if (entry.callback === callback)
                    return true;
            }

            return false;
        }
        clear = () => {
            this._assertUsable();
            assertOutsideStateTransaction(`Action registration`);
            this._entries.clear();
        }
        get size() {
            return this._entries.size;
        }

        //#endregion Registrations

        //#region Occurrences

        call = (...args) => {
            this._assertUsable();
            //An occurrence captures its audience. Later additions belong to later calls;
            //removals cancel registrations even if that occurrence is already queued.
            const occurrence = { args, entries: [...this._entries] };
            if (deferStateOccurrence(() => this._deliver(occurrence)))
                return;

            this._deliver(occurrence);
        }
        _deliver(occurrence) {
            if (this._disposed)
                return;

            this._events.push(occurrence);
            if (this._calling)
                return;

            this._calling = true;
            const errors = [];
            try {
                for (let index = 0; index < this._events.length; index++) {
                    if (index === this._maxEventsPerCall) {
                        errors.push(new Error(`Action ${this.name} exceeded ${this._maxEventsPerCall} occurrences. Possible feedback loop.`));
                        break;
                    }

                    const occurrence = this._events[index];
                    for (const entry of occurrence.entries) {
                        if (!this._entries.has(entry))
                            continue;

                        //Remove before calling so a recursive occurrence cannot repeat a one-shot.
                        if (entry.once)
                            this._entries.delete(entry);

                        try {
                            const callback = entry.callback;
                            callback(...occurrence.args);
                        }
                        catch (error) {
                            errors.push(error);
                        }
                    }
                }
            }
            finally {
                this._events.length = 0;
                this._calling = false;
            }

            throwActionErrors(errors, `Multiple callbacks failed in ${this.name}.`);
        }
        dispose = () => {
            if (currentCalculation !== null)
                throw new Error(`Cannot dispose actions during a calculation.`);

            assertOutsideStateTransaction(`Action disposal`);
            if (this._disposed)
                return;

            this._disposed = true;
            this._entries.clear();
        }

        //#endregion Occurrences
    };

    let UpdateAction = class UpdateAction extends Action {
        constructor(name) {
            super(name, { unique: true });
        }
    };
    let SimpleAction = class SimpleAction extends Action {
        constructor(name) {
            super(name);
        }
    };
    let OnceAction = class OnceAction extends Action {
        constructor(name) {
            super(name, { once: true });
        }

        callAndClear = (...args) => this.call(...args);
    };
    let UpdateOnceAction = class UpdateOnceAction extends Action {
        constructor(name) {
            super(name, { unique: true, once: true });
        }

        callAndClear = (...args) => this.call(...args);
    };

    const Actions = {};
    Object.defineProperties(Actions, {
        Action: { enumerable: true, get: () => Action, set: value => { Action = value; } },
        Update: { enumerable: true, get: () => UpdateAction, set: value => { UpdateAction = value; } },
        Simple: { enumerable: true, get: () => SimpleAction, set: value => { SimpleAction = value; } },
        Event: { enumerable: true, get: () => SimpleAction, set: value => { SimpleAction = value; } },
        Once: { enumerable: true, get: () => OnceAction, set: value => { OnceAction = value; } },
        UpdateOnce: { enumerable: true, get: () => UpdateOnceAction, set: value => { UpdateOnceAction = value; } }
    });

    let Scope = class Scope {
        constructor() {
            this._items = new Map();
            this._disposed = false;
        }

        //#region Ownership

        get isDisposed() {
            return this._disposed;
        }
        add = (item) => {
            if (currentCalculation !== null)
                throw new Error(`Cannot change ownership during a calculation.`);

            assertOutsideStateTransaction(`Scope registration`);
            if (this._disposed)
                throw new Error(`Cannot add to a disposed scope.`);

            if (item === this)
                throw new Error(`A scope cannot own itself.`);

            const cleanup = typeof item === `function` ? item : item?.dispose;
            if (typeof cleanup !== `function`)
                throw new Error(`Scope items must be cleanup functions or disposable objects.`);

            if (!this._items.has(item))
                this._items.set(item, typeof item === `function` ? cleanup : () => cleanup.call(item));

            return item;
        }
        remove = (item) => {
            if (currentCalculation !== null)
                throw new Error(`Cannot change ownership during a calculation.`);

            assertOutsideStateTransaction(`Scope registration`);
            return this._items.delete(item);
        }
        child = () => this.add(new Scope());
        subscribe = (variable, callback) => {
            if (this._disposed)
                throw new Error(`Cannot add to a disposed scope.`);

            if (!(variable instanceof VariableBase))
                throw new Error(`Expected a variable.`);

            return this.add(variable.subscribe(callback));
        }
        manual = (variable) => {
            if (this._disposed)
                throw new Error(`Cannot add to a disposed scope.`);

            return this.add(new ManualVariable(variable));
        }
        dispose = () => {
            if (currentCalculation !== null)
                throw new Error(`Cannot dispose a scope during a calculation.`);

            assertOutsideStateTransaction(`Scope disposal`);
            if (this._disposed)
                return;

            this._disposed = true;
            const cleanups = [...this._items.values()].reverse();
            this._items.clear();
            const errors = [];
            for (const cleanup of cleanups) {
                try {
                    cleanup();
                }
                catch (error) {
                    errors.push(error);
                }
            }

            throwActionErrors(errors, `Multiple scope cleanups failed.`);
        }

        //#endregion Ownership
    };

    //A read signal belongs only to an actively observed lookup. Its revision is
    //not authoritative state and is never saved or included in a change journal.
    class CollectionReadSignal extends IntegerVariable {
        constructor(owner, map, key, observed) {
            super(owner.name + ".lookup", 0);
            this._collectionRevision = true;
            this._mutationOwner = owner;
            this.map = map;
            this.key = key;
            this.observed = observed;
        }
        _unlinkIfUnused() {
            if (this._dependentVariables === null && this._changeCallbacks === null && this.map.get(this.key) === this)
                this.map.delete(this.key);
        }
        update(observed, force = false) {
            if (!force && Object.is(this.observed, observed))
                return;
            this.observed = observed;
            this.value = this._value === Number.MAX_SAFE_INTEGER ? 0 : this._value + 1;
        }
    }

    const collectionType = type => type === undefined ? undefined : requireVariableType(type);
    const collectionValue = (type, value, identity = false) => {
        if (type === undefined)
            return value;
        const normalized = normalizeVariableValue(type, value);
        if (identity && !Object.is(value, normalized))
            throw new TypeError("Collection keys and set members must already have their declared type.");
        //Collections own membership, not objects. Validate structured values but
        //retain their identity so replacement, removal and journal replay agree.
        return Array.isArray(value) && Array.isArray(normalized) ? value : identity ? value : protectCalculatedValue(normalized);
    };

    let ReactiveCollectionBase = class ReactiveCollectionBase {
        constructor(name) {
            this.name = name;
            this._revision = new IntegerVariable(`${name}.revision`, 0);
            this._revision._collectionRevision = true;
            this._revision._mutationOwner = this;
            this._consequenceDemand = 0;
            this._viewReaders = null;
            this._sizeReads = new Map();
        }

        //#region Structural changes

        _trackRead() {
            this._revision.value;
        }
        _observe(map, key, value) {
            if (currentCalculation === null)
                return value;
            let signal = map.get(key);
            if (signal === undefined) {
                signal = new CollectionReadSignal(this, map, key, value);
                map.set(key, signal);
            }
            try {
                signal.value;
            }
            finally {
                //Snapshot/pure operation readers may not retain a graph edge.
                signal._unlinkIfUnused();
            }
            return value;
        }
        _readSize(size) { return this._observe(this._sizeReads, null, size); }
        _updateSize(size) { this._sizeReads.get(null)?.update(size); }
        _updateReads(change) {}
        _assertMutable() {
            if (currentCalculation !== null)
                throw new Error(`Cannot mutate collections during a calculation.`);

            if (this._revision._isNotifying)
                throw new Error(`Cannot recursively change ${this.name}.`);
        }
        _addViewReader(view) {
            if (this._viewReaders === null)
                this._viewReaders = new Set();

            this._viewReaders.add(view);
        }
        _removeViewReader(view) {
            this._viewReaders.delete(view);
            if (!this._viewReaders.size)
                this._viewReaders = null;
        }
        _changed(change = null) {
            return batch(() => {
                markStateMutation(this);
                this._updateReads(change);
                //Supply structural deltas only to active derived views. This is
                //invalidation, not an application callback or eager calculation.
                if (this._viewReaders !== null) {
                    for (const view of this._viewReaders) {
                        view._sourceChanged(change?.kind === `replace` ? null : change);
                    }
                }

                this._revision.value = this._revision._value === Number.MAX_SAFE_INTEGER ? 0 : this._revision._value + 1;
                publishStateMutation(this);
            });
        }
        subscribe = (callback) => this._revision.subscribe(callback);
        unsubscribe = (callback) => this._revision.unsubscribe(callback);
        view = (name, options) => new ReactiveCollectionView(name, this, options);

        //#endregion Structural changes
    };


    let ReactiveList = class ReactiveList extends ReactiveCollectionBase {
        constructor(name, items = [], { snapshot, type } = {}) {
            super(name);
            if (items === null || typeof items[Symbol.iterator] !== `function`)
                throw new Error(`List items must be iterable.`);

            this.elementType = collectionType(type);
            this._items = [...items].map(item => collectionValue(this.elementType, item));
            this._indexReads = new Map();
            this._includesReads = new Map();
            this._indexOfReads = new Map();
            registerSnapshotOption(this, snapshot);
        }

        //#region Reads

        get length() {
            return this._readSize(this._items.length);
        }
        get size() {
            return this.length;
        }
        at = (index) => {
            if (!Number.isInteger(index))
                throw new Error(`List index must be an integer.`);

            return this._observe(this._indexReads, index, this._items.at(index));
        }
        get = (index) => this.at(index);
        includes = (item) => {
            return this._observe(this._includesReads, item, this._items.includes(item));
        }
        indexOf = (item) => {
            return this._observe(this._indexOfReads, item, this._items.indexOf(item));
        }
        toArray = () => {
            this._trackRead();
            return [...this._items];
        }
        [Symbol.iterator]() {
            return this.toArray()[Symbol.iterator]();
        }

        //#endregion Reads

        //#region Mutations

        add = (item) => {
            this._assertMutable();
            item = collectionValue(this.elementType, item);
            this._splice(this._items.length, 0, [item]);
            return item;
        }
        push = (...items) => {
            this._assertMutable();
            if (items.length !== 0) {
                this._splice(this._items.length, 0, items);
            }

            return this._items.length;
        }
        insert = (index, item) => {
            this._validateIndex(index, true);
            item = collectionValue(this.elementType, item);
            this.splice(index, 0, item);
            return item;
        }
        set = (index, item) => {
            this._assertMutable();
            this._validateIndex(index);
            item = collectionValue(this.elementType, item);
            if (!Object.is(this._items[index], item)) {
                this._splice(index, 1, [item]);
            }

            return item;
        }
        splice = (index, deleteCount, ...items) => {
            this._assertMutable();
            this._validateIndex(index, true);
            if (!Number.isInteger(deleteCount) || deleteCount < 0 || deleteCount > this._items.length - index)
                throw new Error(`Invalid delete count.`);

            if (deleteCount === 0 && items.length === 0)
                return [];

            return this._splice(index, deleteCount, items);
        }
        remove = (item) => {
            this._assertMutable();
            const index = this._items.indexOf(item);
            if (index === -1)
                return false;

            this.splice(index, 1);
            return true;
        }
        removeAt = (index) => {
            this._validateIndex(index);
            return this.splice(index, 1)[0];
        }
        move = (from, to) => {
            this._assertMutable();
            if (needsMutationTransaction(this)) return transaction(() => this.move(from, to), { record: false }).result;
            this._validateIndex(from);
            this._validateIndex(to);
            if (from === to)
                return;

            if (needsStateJournal(this)) {
                recordStateChange(this, () => this.move(to, from), () => this.move(from, to),
                    { kind: `listMove`, source: this, from, to });
            }

            const item = this._items.splice(from, 1)[0];
            this._items.splice(to, 0, item);
            this._changed({ kind: `move`, from, to });
        }
        replace = (items) => {
            this._assertMutable();
            if (items === null || typeof items[Symbol.iterator] !== `function`)
                throw new Error(`List items must be iterable.`);

            const replacement = [...items].map(item => collectionValue(this.elementType, item));
            if (replacement.length === this._items.length && replacement.every((item, index) => Object.is(item, this._items[index])))
                return;

            this._replace(replacement);
        }
        clear = () => this.replace([]);
        _splice(index, count, items) {
            if (needsMutationTransaction(this)) return transaction(() => this._splice(index, count, items), { record: false }).result;
            items = items.map(item => collectionValue(this.elementType, item));
            if (needsStateJournal(this)) {
                const removed = this._items.slice(index, index + count);
                const inserted = [...items];
                recordStateChange(this, () => this._splice(index, inserted.length, removed), () => this._splice(index, count, inserted),
                    { kind: `listSplice`, source: this, index, removed: Object.freeze(removed), inserted: Object.freeze(inserted) });
            }

            const removed = this._items.splice(index, count, ...items);
            this._changed({ kind: `splice`, index, count, items: [...items], removed });
            return removed;
        }
        _replace(items) {
            if (needsMutationTransaction(this)) return transaction(() => this._replace(items), { record: false }).result;
            if (needsStateJournal(this)) {
                const previous = [...this._items];
                const next = [...items];
                recordStateChange(this, () => this._replace(previous), () => this._replace(next),
                    { kind: `listReplace`, source: this, before: Object.freeze(previous), after: Object.freeze(next) });
            }

            this._items = [...items];
            this._changed();
        }
        _updateReads(change) {
            this._updateSize(this._items.length);
            //A single replacement only touches the corresponding positive and
            //negative index; shifts and moves inspect observed indices, not all rows.
            if (change?.kind === "splice" && change.count === 1 && change.items.length === 1) {
                for (const index of [change.index, change.index - this._items.length])
                    this._indexReads.get(index)?.update(this._items.at(index));
            }
            else {
                for (const [index, signal] of this._indexReads)
                    signal.update(this._items.at(index));
            }
            if (change?.kind === "splice") {
                for (const item of new Set([...change.removed, ...change.items])) {
                    if (this._includesReads.has(item))
                        this._includesReads.get(item).update(this._items.includes(item));
                }
            }
            else if (change?.kind !== "move") {
                for (const [item, signal] of this._includesReads)
                    signal.update(this._items.includes(item));
            }
            //The first index of another item can move when a preceding item moves.
            for (const [item, signal] of this._indexOfReads)
                signal.update(this._items.indexOf(item));
        }
        _validateIndex(index, allowEnd = false) {
            if (!Number.isInteger(index) || index < 0 || index >= this._items.length + (allowEnd ? 1 : 0))
                throw new Error(`List index is out of range.`);
        }

        //#endregion Mutations
    };


    let ReactiveMap = class ReactiveMap extends ReactiveCollectionBase {
        constructor(name, entries = [], { snapshot, keyType, valueType } = {}) {
            super(name);
            this.keyType = collectionType(keyType);
            this.elementType = collectionType(valueType);
            this._items = this._makeMap(entries);
            this._keyReads = new Map();
            this._hasReads = new Map();
            this._keysReads = new Map();
            registerSnapshotOption(this, snapshot);
        }

        //#region Reads

        get size() {
            return this._readSize(this._items.size);
        }
        get = (key) => {
            return this._observe(this._keyReads, key, this._items.get(key));
        }
        has = (key) => {
            return this._observe(this._hasReads, key, this._items.has(key));
        }
        entries = () => {
            this._trackRead();
            return [...this._items.entries()][Symbol.iterator]();
        }
        keys = () => {
            this._observe(this._keysReads, null, null);
            return [...this._items.keys()][Symbol.iterator]();
        }
        values = () => {
            this._trackRead();
            return [...this._items.values()][Symbol.iterator]();
        }
        [Symbol.iterator]() {
            return this.entries();
        }

        //#endregion Reads

        //#region Mutations

        set = (key, value) => {
            this._assertMutable();
            if (needsMutationTransaction(this)) return transaction(() => this.set(key, value), { record: false }).result;
            key = collectionValue(this.keyType, key, true);
            value = collectionValue(this.elementType, value);
            const hadKey = this._items.has(key);
            if (hadKey && Object.is(this._items.get(key), value))
                return this;

            if (needsStateJournal(this)) {
                const had = this._items.has(key);
                const before = this._items.get(key);
                recordStateChange(this, () => had ? this.set(key, before) : this.delete(key), () => this.set(key, value),
                    { kind: `mapSet`, source: this, key, had, before, after: value });
            }

            this._items.set(key, value);
            this._changed({ kind: `set`, key, value, keysChanged: !hadKey });
            return this;
        }
        delete = (key) => {
            this._assertMutable();
            if (needsMutationTransaction(this)) return transaction(() => this.delete(key), { record: false }).result;
            if (!this._items.has(key))
                return false;

            if (needsStateJournal(this)) {
                //Map insertion order is observable. Keep the old ordered entries
                //only for a removal (restoring a deleted key otherwise appends it).
                const before = [...this._items];
                recordStateChange(this, () => this.replace(before), () => this.delete(key),
                    { kind: `mapDelete`, source: this, key, before: this._items.get(key) });
            }

            this._items.delete(key);
            this._changed({ kind: `delete`, key, keysChanged: true });
            return true;
        }
        clear = () => {
            this._assertMutable();
            if (this._items.size !== 0)
                this.replace([]);
        }

        replace = entries => {
            this._assertMutable();
            if (needsMutationTransaction(this)) return transaction(() => this.replace(entries), { record: false }).result;
            const replacement = this._makeMap(entries);
            const before = [...this._items];
            const after = [...replacement];
            if (before.length === after.length && before.every(([key, value], index) => Object.is(key, after[index][0]) && Object.is(value, after[index][1])))
                return;

            if (needsStateJournal(this)) {
                recordStateChange(this, () => this.replace(before), () => this.replace(after),
                    { kind: `mapReplace`, source: this, before: Object.freeze(before.map(Object.freeze)), after: Object.freeze(after.map(Object.freeze)) });
            }

            const keysChanged = before.length !== after.length || before.some(([key], index) => !Object.is(key, after[index]?.[0]));
            this._items = replacement;
            this._changed({ kind: `replace`, keysChanged });
        }

        _makeMap(entries) {
            const result = new Map();
            for (const [key, value] of entries)
                result.set(collectionValue(this.keyType, key, true), collectionValue(this.elementType, value));
            return result;
        }
        _updateReads(change) {
            this._updateSize(this._items.size);
            if (change?.kind === "set" || change?.kind === "delete") {
                this._keyReads.get(change.key)?.update(this._items.get(change.key));
                this._hasReads.get(change.key)?.update(this._items.has(change.key));
            }
            else {
                for (const [key, signal] of this._keyReads)
                    signal.update(this._items.get(key));
                for (const [key, signal] of this._hasReads)
                    signal.update(this._items.has(key));
            }
            if (change?.keysChanged)
                this._keysReads.get(null)?.update(null, true);
        }
        //#endregion Mutations
    };

    let ReactiveSet = class ReactiveSet extends ReactiveCollectionBase {
        constructor(name, values = [], { snapshot, type } = {}) {
            super(name);
            this.elementType = collectionType(type);
            this._items = new Set([...values].map(value => collectionValue(this.elementType, value, true)));
            this._hasReads = new Map();
            registerSnapshotOption(this, snapshot);
        }

        get size() {
            return this._readSize(this._items.size);
        }
        has = (value) => {
            return this._observe(this._hasReads, value, this._items.has(value));
        }
        values = () => {
            this._trackRead();
            return [...this._items][Symbol.iterator]();
        }
        [Symbol.iterator]() {
            return this.values();
        }
        add = (value) => {
            this._assertMutable();
            if (needsMutationTransaction(this)) return transaction(() => this.add(value), { record: false }).result;
            value = collectionValue(this.elementType, value, true);
            if (!this._items.has(value)) {
                if (needsStateJournal(this)) {
                    recordStateChange(this, () => this.delete(value), () => this.add(value),
                        { kind: `setAdd`, source: this, value });
                }

                this._items.add(value);
                this._changed({ kind: `set`, key: value, value });
            }

            return this;
        }
        delete = (value) => {
            this._assertMutable();
            if (needsMutationTransaction(this)) return transaction(() => this.delete(value), { record: false }).result;
            if (!this._items.has(value))
                return false;

            if (needsStateJournal(this)) {
                const before = [...this._items];
                recordStateChange(this, () => this.replace(before), () => this.delete(value),
                    { kind: `setDelete`, source: this, value });
            }

            this._items.delete(value);
            this._changed({ kind: `delete`, key: value });
            return true;
        }
        clear = () => {
            this._assertMutable();
            if (this._items.size !== 0)
                this.replace([]);
        }
        replace = values => {
            this._assertMutable();
            if (needsMutationTransaction(this)) return transaction(() => this.replace(values), { record: false }).result;
            const replacement = new Set([...values].map(value => collectionValue(this.elementType, value, true)));
            const before = [...this._items];
            const after = [...replacement];
            if (before.length === after.length && before.every((value, index) => Object.is(value, after[index])))
                return;

            if (needsStateJournal(this)) {
                recordStateChange(this, () => this.replace(before), () => this.replace(after),
                    { kind: `setReplace`, source: this, before: Object.freeze(before), after: Object.freeze(after) });
            }

            this._items = replacement;
            this._changed();
        }
        _updateReads(change) {
            this._updateSize(this._items.size);
            if (change?.kind === "set" || change?.kind === "delete")
                this._hasReads.get(change.key)?.update(this._items.has(change.key));
            else {
                for (const [value, signal] of this._hasReads)
                    signal.update(this._items.has(value));
            }
        }
    };


    //AVL tree with subtree sizes: insertion, removal, rank and indexed access
    //are logarithmic. A range visits only its members and boundary paths.
    const collectionNodeSize = node => node?.size ?? 0;
    const collectionNodeHeight = node => node?.height ?? 0;
    const updateCollectionNode = node => {
        node.size = 1 + collectionNodeSize(node.left) + collectionNodeSize(node.right);
        node.height = 1 + Math.max(collectionNodeHeight(node.left), collectionNodeHeight(node.right));
        return node;
    };
    const rotateCollectionLeft = node => {
        const next = node.right;
        node.right = next.left;
        next.left = updateCollectionNode(node);
        return updateCollectionNode(next);
    };
    const rotateCollectionRight = node => {
        const next = node.left;
        node.left = next.right;
        next.right = updateCollectionNode(node);
        return updateCollectionNode(next);
    };
    const balanceCollectionNode = node => {
        updateCollectionNode(node);
        const difference = collectionNodeHeight(node.left) - collectionNodeHeight(node.right);
        if (difference > 1) {
            if (collectionNodeHeight(node.left.left) < collectionNodeHeight(node.left.right))
                node.left = rotateCollectionLeft(node.left);

            return rotateCollectionRight(node);
        }

        if (difference < -1) {
            if (collectionNodeHeight(node.right.right) < collectionNodeHeight(node.right.left))
                node.right = rotateCollectionRight(node.right);

            return rotateCollectionLeft(node);
        }

        return node;
    };

    let CollectionOrderIndex = class CollectionOrderIndex {
        constructor(compare) {
            this._compare = compare;
            this._root = null;
        }
        get size() { return collectionNodeSize(this._root); }
        clear() { this._root = null; }
        _insert(node, row) {
            if (node === null)
                return { row, left: null, right: null, height: 1, size: 1 };

            const order = this._compare(row, node.row);
            if (order < 0) {
                node.left = this._insert(node.left, row);
            }
            else if (order > 0) {
                node.right = this._insert(node.right, row);
            }
            else {
                throw new Error(`Duplicate row in collection order index.`);
            }

            return balanceCollectionNode(node);
        }
        insert(row) {
            this._root = this._insert(this._root, row);
        }
        _removeFirst(node) {
            if (node.left === null)
                return node.right;

            node.left = this._removeFirst(node.left);
            return balanceCollectionNode(node);
        }
        _remove(node, row) {
            if (node === null)
                throw new Error(`Collection order index lost a row.`);

            const order = this._compare(row, node.row);
            if (order < 0) {
                node.left = this._remove(node.left, row);
            }
            else if (order > 0) {
                node.right = this._remove(node.right, row);
            }
            else {
                if (node.row !== row)
                    throw new Error(`Collection order index has inconsistent comparison.`);

                if (node.left === null)
                    return node.right;

                if (node.right === null)
                    return node.left;

                let first = node.right;
                while (first.left !== null) {
                    first = first.left;
                }

                node.row = first.row;
                node.right = this._removeFirst(node.right);
            }

            return balanceCollectionNode(node);
        }
        remove(row) {
            this._root = this._remove(this._root, row);
        }
        at(index) {
            let node = this._root;
            while (node !== null) {
                const leftSize = collectionNodeSize(node.left);
                if (index < leftSize) {
                    node = node.left;
                }
                else if (index === leftSize) {
                    return node.row;
                }
                else {
                    index -= leftSize + 1;
                    node = node.right;
                }
            }

            return undefined;
        }
        rank(row) {
            let node = this._root;
            let rank = 0;
            while (node !== null) {
                const order = this._compare(row, node.row);
                if (order < 0) {
                    node = node.left;
                }
                else {
                    rank += collectionNodeSize(node.left);
                    if (order === 0)
                        return node.row === row ? rank : -1;

                    rank++;
                    node = node.right;
                }
            }

            return -1;
        }
        lowerBound(compare) {
            let node = this._root;
            let rank = 0;
            while (node !== null) {
                if (compare(node.row) < 0) {
                    rank += 1 + collectionNodeSize(node.left);
                    node = node.right;
                }
                else {
                    node = node.left;
                }
            }

            return rank;
        }
        _collect(node, start, end, offset, result) {
            if (node === null || end <= offset || start >= offset + node.size)
                return;

            const index = offset + collectionNodeSize(node.left);
            this._collect(node.left, start, end, offset, result);
            if (index >= start && index < end)
                result.push(node.row);

            this._collect(node.right, start, end, index + 1, result);
        }
        slice(start, end) {
            const result = [];
            this._collect(this._root, start, end, 0, result);
            return result;
        }
    };

    //#region Immutable projection keys

    const collectionPrimitiveType = value => {
        if (value === null)
            return 0;

        switch (typeof value) {
            case `boolean`: return 1;
            case `number`:
                if (Number.isFinite(value))
                    return 2;

                break;
            case `bigint`: return 3;
            case `string`: return 4;
        }

        throw new TypeError(`Collection keys must be null, boolean, finite numbers, bigint or strings.`);
    };
    const collectionSortType = value => {
        if (value instanceof FractionBase)
            return 5;

        if (value instanceof BigNumber)
            return 6;

        return collectionPrimitiveType(value);
    };
    const compareCollectionKeys = (a, b) => {
        if (a === b)
            return 0;

        const typeA = collectionSortType(a);
        const typeB = collectionSortType(b);
        if (typeA !== typeB)
            return typeA < typeB ? -1 : 1;

        if (typeA === 5 || typeA === 6)
            return a.compareTo(b);

        return a < b ? -1 : 1;
    };
    const collectionPureCalculation = {
        _registerInputVariable() {
            throw new Error(`Collection IDs and comparators must not read reactive variables; use projection selectors for reactive values.`);
        }
    };
    const readCollectionPure = callback => {
        const previous = currentCalculation;
        currentCalculation = collectionPureCalculation;
        try {
            return operationResult(callback());
        }
        finally {
            currentCalculation = previous;
        }
    };
    const compareCollectionProjection = (compare, a, b) => {
        const result = compare === null ? compareCollectionKeys(a, b) : readCollectionPure(() => compare(a, b));
        if (typeof result !== `number` || !Number.isFinite(result))
            throw new TypeError(`Collection comparator must return a finite number.`);

        return result < 0 ? -1 : result > 0 ? 1 : 0;
    };
    const collectionViewId = key => {
        collectionPrimitiveType(key);
        if (key === null || key === ``)
            throw new TypeError(`Collection view requires a nonempty stable ID.`);

        return key;
    };
    const collectionSliceIndex = (value, length) => {
        if (!Number.isSafeInteger(value))
            throw new TypeError(`Collection index must be a safe integer.`);

        return Math.min(length, Math.max(0, value < 0 ? length + value : value));
    };
    let DuplicateCollectionViewIdError = class DuplicateCollectionViewIdError extends Error {
        constructor(id) {
            super(`Duplicate collection view ID: ${String(id)}`);
        }
    };

    //#endregion Immutable projection keys

    //#region Lazy, independently tracked row projections

    //Explicit internal edges avoid scanning all unchanged projections to
    //rediscover the same dependency set when one row becomes invalid.
    let CollectionViewProjection = class CollectionViewProjection extends DependentVariable {
        constructor(view, row) {
            super(`CollectionView.row`, () => view._project(row), { type: VariableType.RECORD });
            this._view = view;
            this._row = row;
        }
        _invalidateCachedValue() {
            if (this._isValid)
                this._view._dirtyRows.add(this._row);

            super._invalidateCachedValue();
        }
    };

    let CollectionViewRevision = class CollectionViewRevision extends DependentVariable {
        constructor(view) {
            super(`CollectionView.revision`, () => view._reconcile(), { type: VariableType.INTEGER });
            this._view = view;
        }
        _unlinkIfUnused() {
            const linked = this._isLinked;
            super._unlinkIfUnused();
            if (linked && !this._isLinked)
                this._view._releaseIndex();
        }
    };

    //#endregion Lazy, independently tracked row projections

    let ReactiveCollectionView = class ReactiveCollectionView {
        constructor(name, source, { key = source instanceof ReactiveMap ? (_item, sourceKey) => sourceKey : item => item,
            filter = null, sortBy = null, compare = null, descending = false, groupBy = null, compareGroups = null } = {}) {
            if (!(source instanceof ReactiveList || source instanceof ReactiveMap || source instanceof ReactiveSet))
                throw new TypeError(`Collection view requires a ReactiveList, ReactiveMap or ReactiveSet.`);

            if (typeof name !== `string` || name === `` || /\s/.test(name))
                throw new TypeError(`Collection view name must be nonempty without whitespace.`);

            for (const selector of [key, filter, sortBy, compare, groupBy, compareGroups]) {
                if (selector !== null)
                    requireOperationFunction(selector, `Collection view selector`);
            }

            if (typeof key !== `function` || typeof descending !== `boolean` || compare !== null && sortBy === null ||
                compareGroups !== null && groupBy === null)
                throw new TypeError(`Invalid collection view options.`);

            this.name = name;
            this._source = source;
            Object.defineProperty(this, `source`, { get: () => this._source, enumerable: true });
            this._key = key;
            this._filter = filter;
            this._sortBy = sortBy;
            this._compare = compare;
            this._descending = descending;
            this._groupBy = groupBy;
            this._compareGroups = compareGroups;
            this._isList = source instanceof ReactiveList;
            this._isMap = source instanceof ReactiveMap;
            this._signal = new CollectionViewRevision(this);
            this._index = new CollectionOrderIndex((a, b) => this._compareRows(a, b));
            this._rowsById = new Map();
            this._sourceRows = [];
            this._sourceEntries = new Map();
            this._groupCounts = new Map();
            this._dirtyRows = new Set();
            this._changes = [];
            this._order = 0n;
            this._revision = 0;
            this._needsReset = true;
            this._listening = false;
            this._disposed = false;
        }

        //#region Read-only collection access

        get isActive() { return this._signal.isLinked; }
        get isDisposed() { return this._disposed; }
        get revision() { return this._read(() => this._revision); }
        get length() { return this._read(() => this._index.size); }
        get size() { return this.length; }
        get isGrouped() { return this._groupBy !== null; }
        _assertLive() {
            if (this._disposed)
                throw new Error(`Collection view is disposed.`);
        }
        _read(callback) {
            this._assertLive();
            if (currentCalculation !== null) {
                this._signal.value;
                return callback();
            }

            //One-shot reads need not retain the graph. A caller can explicitly
            //retain a handle for repeated indexed access outside calculations.
            const reader = new ManualVariable(this._signal);
            try {
                reader.value;
                return callback();
            }
            finally {
                reader.dispose();
            }
        }
        retain = () => {
            this._assertLive();
            return new ManualVariable(this._signal);
        };
        subscribe = callback => {
            this._assertLive();
            return this._signal.subscribe(callback);
        };
        unsubscribe = callback => this._signal.unsubscribe(callback);
        _rowAt(index) {
            if (!Number.isSafeInteger(index))
                throw new TypeError(`Collection index must be a safe integer.`);

            return this._index.at(index < 0 ? this._index.size + index : index);
        }
        at = index => this._read(() => this._rowAt(index)?.item);
        get = index => this.at(index);
        idAt = index => this._read(() => this._rowAt(index)?.id);
        has = id => this._read(() => this._rowsById.get(id)?.projectionValue?.included === true);
        getById = id => this._read(() => {
            const row = this._rowsById.get(id);
            return row?.projectionValue?.included ? row.item : undefined;
        });
        indexOfKey = id => this._read(() => {
            const row = this._rowsById.get(id);
            return row?.projectionValue?.included ? this._index.rank(row) : -1;
        });
        slice = (start = 0, end = undefined) => this._read(() => {
            const length = this._index.size;
            const first = collectionSliceIndex(start, length);
            const last = end === undefined ? length : collectionSliceIndex(end, length);
            return this._index.slice(first, Math.max(first, last)).map(row => row.item);
        });
        toArray = () => this.slice();
        [Symbol.iterator]() { return this.toArray()[Symbol.iterator](); }
        groupOf = id => this._read(() => {
            const row = this._rowsById.get(id);
            return row?.projectionValue?.included && this.isGrouped ? row.projectionValue.group : undefined;
        });
        groups = () => this._read(() => {
            if (!this.isGrouped)
                return Object.freeze([]);

            let start = 0;
            const keys = [...this._groupCounts.keys()].sort((a, b) => this._groupOrder(a, b));
            return Object.freeze(keys.map(key => {
                const count = this._groupCounts.get(key);
                const result = Object.freeze({ key, start, count });
                start += count;
                return result;
            }));
        });
        _groupRange(key) {
            const count = this._groupCounts.get(key);
            if (!this.isGrouped || count === undefined)
                return undefined;

            const start = this._index.lowerBound(row => this._groupOrder(row.projectionValue.group, key));
            return Object.freeze({ key, start, count });
        }
        group = key => this._read(() => this._groupRange(key));
        groupItems = key => this._read(() => {
            const group = this._groupRange(key);
            return group === undefined ? [] : this._index.slice(group.start, group.start + group.count).map(row => row.item);
        });

        //#endregion Read-only collection access

        //#region Incremental index updates

        _groupOrder(a, b) {
            //Distinct groups remain separate even if the custom comparison ties.
            return a === b ? 0 : compareCollectionProjection(this._compareGroups, a, b) || compareCollectionKeys(a, b);
        }
        _sortOrder(a, b) {
            const result = compareCollectionProjection(this._compare, a, b);
            return this._descending ? -result : result;
        }
        _compareRows(a, b) {
            const before = a.projectionValue;
            const after = b.projectionValue;
            return this._groupOrder(before.group, after.group) || this._sortOrder(before.sort, after.sort) ||
                (a.order < b.order ? -1 : a.order > b.order ? 1 : 0);
        }
        _project(row) {
            const args = [row.item, row.sourceKey];
            const included = this._filter === null ? true : operationResult(this._filter(...args));
            if (typeof included !== `boolean`)
                throw new TypeError(`Collection filter must return a boolean.`);

            if (!included)
                return Object.freeze({ included: false, group: null, sort: null });

            const group = this._groupBy === null ? null : operationResult(this._groupBy(...args));
            collectionPrimitiveType(group);
            const sort = this._sortBy === null ? null : operationResult(this._sortBy(...args));
            if (this._compare === null)
                collectionSortType(sort);

            //Sort keys are detached values rather than mutable row references.
            return Object.freeze({ included: true, group, sort: ownSnapshotValue(sort) });
        }
        _addRow(item, sourceKey, order) {
            const id = collectionViewId(readCollectionPure(() => this._key(item, sourceKey)));
            if (this._rowsById.has(id))
                throw new DuplicateCollectionViewIdError(id);

            const row = { id, item, sourceKey, order, projection: null, projectionValue: null };
            row.projection = new CollectionViewProjection(this, row);
            row.projection._addDependentVariable(this._signal);
            this._rowsById.set(id, row);
            this._dirtyRows.add(row);
            return row;
        }
        _countGroup(group, delta) {
            const count = (this._groupCounts.get(group) ?? 0) + delta;
            if (count === 0) {
                this._groupCounts.delete(group);
            }
            else {
                this._groupCounts.set(group, count);
            }
        }
        _removeRow(row) {
            const included = row.projectionValue?.included === true;
            if (included) {
                this._index.remove(row);
                this._countGroup(row.projectionValue.group, -1);
            }

            this._rowsById.delete(row.id);
            this._dirtyRows.delete(row);
            row.projection._removeDependentVariable(this._signal);
            return included;
        }
        _applyProjection(row) {
            const before = row.projectionValue;
            const next = row.projection[readDependentValue]();
            if (before?.included && next.included && before.group === next.group &&
                this._sortOrder(before.sort, next.sort) === 0) {
                row.projectionValue = next;
                return false;
            }

            let oldRank = -1;
            if (before?.included) {
                oldRank = this._index.rank(row);
                this._index.remove(row);
                this._countGroup(before.group, -1);
            }

            row.projectionValue = next;
            if (!next.included)
                return oldRank !== -1;

            this._index.insert(row);
            this._countGroup(next.group, 1);
            return oldRank !== this._index.rank(row) || before?.group !== next.group;
        }
        _applyListChange(change) {
            const rows = this._sourceRows;
            if (change.kind === `splice`) {
                let changed = false;
                for (let i = change.index; i < change.index + change.count; i++) {
                    changed = this._removeRow(rows[i]) || changed;
                }

                const inserted = change.items.map((item, index) => this._addRow(item, undefined, change.index + index));
                rows.splice(change.index, change.count, ...inserted);
                if (change.count !== inserted.length) {
                    for (let i = change.index + inserted.length; i < rows.length; i++) {
                        rows[i].order = i;
                    }
                }

                return changed;
            }

            if (change.kind !== `move`)
                throw new Error(`Unknown list view change.`);

            const row = rows[change.from];
            const included = row.projectionValue?.included === true;
            const oldRank = included ? this._index.rank(row) : -1;
            if (included)
                this._index.remove(row);

            rows.splice(change.from, 1);
            rows.splice(change.to, 0, row);
            for (let i = Math.min(change.from, change.to); i <= Math.max(change.from, change.to); i++) {
                rows[i].order = i;
            }

            if (!included)
                return false;

            this._index.insert(row);
            return oldRank !== this._index.rank(row);
        }
        _applyKeyedChange(change) {
            const before = this._sourceEntries.get(change.key);
            const changed = before === undefined ? false : this._removeRow(before);
            if (change.kind === `delete`) {
                this._sourceEntries.delete(change.key);
            }
            else if (change.kind === `set`) {
                const order = before?.order ?? ++this._order;
                this._sourceEntries.set(change.key, this._addRow(change.value, this._isMap ? change.key : undefined, order));
            }
            else {
                throw new Error(`Unknown keyed collection view change.`);
            }

            return changed;
        }
        _sourceChanged(change) {
            if (change === null) {
                this._needsReset = true;
                this._changes.length = 0;
            }
            else if (!this._needsReset) {
                this._changes.push(change);
            }

            this._signal._invalidateCachedValue();
        }
        _clearRows() {
            for (const row of this._rowsById.values()) {
                row.projection._removeDependentVariable(this._signal);
            }

            this._rowsById.clear();
            this._sourceRows.length = 0;
            this._sourceEntries.clear();
            this._groupCounts.clear();
            this._dirtyRows.clear();
            this._changes.length = 0;
            this._index.clear();
            this._order = 0n;
            this._needsReset = true;
        }
        _releaseIndex() {
            if (this._listening) {
                this.source._removeViewReader(this);
                this._listening = false;
            }

            this._clearRows();
        }
        _buildRows() {
            this._clearRows();
            if (this._isList) {
                for (const item of this.source._items) {
                    this._sourceRows.push(this._addRow(item, undefined, this._sourceRows.length));
                }
            }
            else if (this._isMap) {
                for (const [key, item] of this.source._items) {
                    this._sourceEntries.set(key, this._addRow(item, key, ++this._order));
                }
            }
            else {
                for (const item of this.source._items) {
                    this._sourceEntries.set(item, this._addRow(item, undefined, ++this._order));
                }
            }

            this._needsReset = false;
        }
        _reconcile() {
            this._assertLive();
            if (!this._listening) {
                this.source._addViewReader(this);
                this._listening = true;
            }

            let changed = this._needsReset;
            try {
                if (this._needsReset) {
                    this._buildRows();
                }
                else {
                    try {
                        for (const change of this._changes) {
                            changed = (this._isList ? this._applyListChange(change) : this._applyKeyedChange(change)) || changed;
                        }
                    }
                    catch (error) {
                        if (!(error instanceof DuplicateCollectionViewIdError))
                            throw error;

                        //A batch can temporarily duplicate IDs while swapping
                        //items. Validate its final source, not intermediate IDs.
                        this._buildRows();
                        changed = true;
                    }

                    this._changes.length = 0;
                }

                for (const row of this._dirtyRows) {
                    changed = this._applyProjection(row) || changed;
                }

                this._dirtyRows.clear();
                if (changed)
                    this._revision = this._revision === Number.MAX_SAFE_INTEGER ? 0 : this._revision + 1;

                return this._revision;
            }
            catch (error) {
                //Never make a partially applied index available to readers.
                this._clearRows();
                throw error;
            }
        }

        //#endregion Incremental index updates

        dispose = () => {
            assertOperationMutation();
            assertOutsideStateTransaction(`Collection view disposal`);
            if (this._disposed)
                return;

            this._disposed = true;
            this._releaseIndex();
            this._signal._invalidateCachedValue();
            dispatchVariableChanges();
        };
    };


    let AggregateVariable = class AggregateVariable extends DependentVariable {
        constructor(name, items, operation, initialValue, selector = item => item instanceof VariableBase ? item.value : item, { type } = {}) {
            if (typeof operation !== `function` || typeof selector !== `function`)
                throw new Error(`Aggregate operation and selector must be functions.`);

            if (items === null || items === undefined || typeof items[Symbol.iterator] !== `function`)
                throw new Error(`Aggregate items must be iterable.`);

            const list = items instanceof ReactiveList ? items : new ReactiveList(`${name}.items`, items);
            const seed = typeof initialValue === `function` ? initialValue : freezeOwnedValue(cloneOwnedValue(initialValue));
            super(name, () => {
                let result = typeof seed === `function` ? seed() : cloneOwnedValue(seed);
                let index = 0;
                for (const item of list) {
                    result = operation(result, selector(item, index), index);
                    index++;
                }

                return result;
            }, { type });
            this.items = list;
        }

        add = (item) => this.items.add(item);
        remove = (item) => this.items.remove(item);
        clear = () => this.items.clear();
    };

    let SumVariable = class SumVariable extends AggregateVariable {
        constructor(name, items = [], { bigNumber = false, selector } = {}) {
            super(name, items, (a, b) => bigNumber ? a.add(b) : a + b, bigNumber ? () => BigNumber.from(0) : 0, selector, { type: bigNumber ? VariableType.BIG_NUMBER : VariableType.NUMBER });
        }
    };
    let ProductVariable = class ProductVariable extends AggregateVariable {
        constructor(name, items = [], { bigNumber = false, selector } = {}) {
            super(name, items, (a, b) => bigNumber ? a.multiply(b) : a * b, bigNumber ? () => BigNumber.from(1) : 1, selector, { type: bigNumber ? VariableType.BIG_NUMBER : VariableType.NUMBER });
        }
    };

    const createNumericArithmetic = type => {
        if (![VariableType.INTEGER, VariableType.NUMBER, VariableType.FRACTION, VariableType.BIG_NUMBER].includes(type))
            throw new TypeError(`Expected an integer, number, fraction or BigNumber amount type.`);

        //Exact integer sums may exceed the public Number range during a search.
        //Keep the intermediate value exact and check only at the public boundary.
        const exact = type === VariableType.INTEGER || type === VariableType.FRACTION;
        const from = exact ? value => FractionBase.from(value) : value => BigNumber.from(value);
        const input = value => from(normalizeVariableValue(type, value));
        const publish = value => {
            if (type === VariableType.INTEGER) {
                const numerator = BigInt(value.numerator);
                if (BigInt(value.denominator) !== 1n || numerator > BigInt(Number.MAX_SAFE_INTEGER) || numerator < BigInt(Number.MIN_SAFE_INTEGER))
                    throw new RangeError(`Amount is outside the safe integer range.`);

                return Number(numerator);
            }

            if (type === VariableType.NUMBER)
                return value.toNumber();

            return protectCalculatedValue(value);
        };
        const approximate = value => {
            if (exact)
                return value.toNumber();

            //BigNumber.toNumber deliberately rejects out-of-range values.
            if (value.exponent > 1023)
                return value.isNegative ? -Infinity : Infinity;

            if (value.exponent < -1074)
                return 0;

            return value.significand * 2 ** value.exponent;
        };

        return Object.freeze({ type, exact, from, input, publish, approximate, zero: protectCalculatedValue(from(0)), one: protectCalculatedValue(from(1)) });
    };

    //#region Read-only calculations and synchronous mutations

    const assertOperationMutation = () => {
        if (currentCalculation !== null)
            throw new Error(`Cannot perform operations during a calculation.`);
    };

    const readOperationCalculation = (calculate, type) => {
        if (currentCalculation !== null)
            return normalizeVariableValue(type, calculate());

        const variable = new DependentVariable(`OperationCheck`, calculate, { type });
        const reader = new ManualVariable(variable);
        try {
            return reader.value;
        }
        finally {
            reader.dispose();
        }
    };

    const requireOperationFunction = (callback, name) => {
        if (typeof callback !== `function` || callback.constructor?.name === `AsyncFunction` || callback.constructor?.name === `GeneratorFunction` || callback.constructor?.name === `AsyncGeneratorFunction`)
            throw new TypeError(`${name} must be a synchronous function.`);

        return callback;
    };

    const operationResult = result => {
        if (result !== null && (typeof result === `object` || typeof result === `function`) && (typeof result.then === `function` || typeof result.next === `function` && (typeof result[Symbol.iterator] === `function` || typeof result[Symbol.asyncIterator] === `function`)))
            throw new Error(`Operation callbacks must finish synchronously.`);

        return result;
    };

    //Optional instance admission policy. Journal replay preflights it once per
    //owner; internal inverses must never re-enter application admission policy.
    const instanceMutationGuard = Symbol(`instance mutation guard`);
    const installInstanceMutationGuard = (source, callback) => {
        if (callback !== undefined)
            source[instanceMutationGuard] = requireOperationFunction(callback, `Mutation guard`);
    };
    const assertInstanceMutation = source => {
        const guard = source[instanceMutationGuard];
        if (guard !== undefined) operationResult(guard());
    };

    const runOperationCallbacks = (callbacks, message) => {
        const errors = [];
        for (const callback of callbacks) {
            try {
                callback();
            }
            catch (error) {
                errors.push(error);
            }
        }

        throwActionErrors(errors, message);
    };

    //#endregion Read-only calculations and synchronous mutations

    //#region Exact elapsed time

    //Elapsed units belong to the caller (seconds, milliseconds, turns, etc.).
    //Decimal Number inputs become exact fractions, so 0.1 + 0.1 + 0.1 reaches 0.3.
    const operationZeroTime = new Fraction(0);
    const operationTime = (value, { positive = false, nullable = false } = {}) => {
        if (nullable && value === null)
            return null;

        if (!(value instanceof FractionBase) && (typeof value !== `number` || !Number.isFinite(value)))
            throw new TypeError(`Elapsed time must be a finite Number or Fraction.`);

        const time = FractionBase.from(value);
        if (time.compareTo(operationZeroTime) < (positive ? 1 : 0))
            throw new RangeError(positive ? `Time interval must be positive.` : `Elapsed time cannot be negative.`);

        return time;
    };

    const subtractOperationTime = (time, elapsed) => {
        const remaining = time.subtract(elapsed);
        return remaining.compareTo(operationZeroTime) < 0 ? operationZeroTime : remaining;
    };

    const minOperationTime = (left, right) => left === null ? right : right === null ? left : left.compareTo(right) <= 0 ? left : right;
    const requireOperationLimit = value => {
        if (!Number.isSafeInteger(value) || value < 1)
            throw new RangeError(`Maximum events must be a positive safe integer.`);

        return value;
    };

    //#endregion Exact elapsed time

    //#region Mutation journal infrastructure

    let currentStateTransaction = null;
    let replayingStateChange = false;
    const mutationVersions = new WeakMap();
    const stateMutationCallbacks = new WeakMap();
    const allMutationKeys = Symbol(`allMutationKeys`);
    const stateOccurrenceBatches = new WeakMap();
    const suppressedConsequenceFrames = [];
    const maxConsequenceSteps = 1000;

    const consequencesSuppressed = () => replayingStateChange || suppressedConsequenceFrames.length !== 0;
    const mutationSource = source => source?._mutationOwner ?? source;
    const needsMutationTransaction = source => currentStateTransaction === null && !replayingStateChange &&
        (stateMutationCallbacks.has(source) || !suppressedConsequenceFrames.length && source._consequenceDemand > 0);
    const stateConsequenceBudget = () => {
        let frame = currentStateTransaction;
        while (frame.parent !== null) frame = frame.parent;
        return frame.consequenceBudget ??= { steps: 0, calls: new Map(), mutationDepth: 0 };
    };
    const requireConsequenceStep = key => {
        const budget = stateConsequenceBudget();
        const calls = (budget.calls.get(key) ?? 0) + 1;
        budget.calls.set(key, calls);
        if (calls > maxConsequenceSteps || ++budget.steps > 100000)
            throw new Error(`Transaction exceeded its consequence limit (${maxConsequenceSteps} calls per key, 100000 total). Possible feedback loop.`);
    };
    const addStateMutationCallback = (source, callback, runWhileSuppressed = false, selection = null) => {
        source = mutationSource(source);
        const key = selection === null ? allMutationKeys : selection.key;
        let registry = stateMutationCallbacks.get(source);
        if (registry === undefined) {
            if (source instanceof DocumentMutationSource) source.attach();
            stateMutationCallbacks.set(source, registry = { all: new Map(), keyed: new Map(), size: 0, sequence: 0 });
        }
        let callbacks;
        if (key === allMutationKeys) callbacks = registry.all;
        else {
            callbacks = registry.keyed.get(key);
            if (callbacks === undefined) registry.keyed.set(key, callbacks = new Map());
        }
        const existing = callbacks.get(callback);
        if (existing !== undefined) return existing;
        const dispose = () => {
            if (callbacks.get(callback) !== dispose) return false;
            callbacks.delete(callback);
            registry.size--;
            if (key !== allMutationKeys && !callbacks.size) registry.keyed.delete(key);
            if (!registry.size) {
                stateMutationCallbacks.delete(source);
                if (source instanceof DocumentMutationSource) source.detach();
            }
            return true;
        };
        dispose.dispose = dispose;
        dispose.runWhileSuppressed = runWhileSuppressed;
        dispose.sequence = registry.sequence++;
        dispose.callback = callback;
        dispose.isRegistered = () => callbacks.get(callback) === dispose;
        dispose.replay = details => {
            if (!dispose.isRegistered()) return;
            const update = () => {
                const prior = replayingStateChange;
                replayingStateChange = true;
                try { for (const detail of details) operationResult(callback(detail)); }
                finally { replayingStateChange = prior; }
            };
            //Rebase internal bindings before their committed notifications, then
            //restore the normal presentation callback boundary.
            if (currentStateTransaction === null) transaction(update, { record: false }); else update();
        };
        callbacks.set(callback, dispose);
        registry.size++;
        return dispose;
    };
    const onMutation = (source, callback, options = {}) => {
        assertOperationMutation();
        assertOutsideStateTransaction(`Mutation hook registration`);
        source = mutationSource(source);
        if (source instanceof DocumentMutationSource) source.document._assertLive();
        if (source === null || typeof source !== `object` && typeof source !== `function` || source instanceof DependentVariable || source._collectionRevision)
            throw new TypeError(`Mutation hooks require an authoritative state source; use Reaction for a calculation.`);
        requireOperationFunction(callback, `Mutation hook`);
        if (options === null || typeof options !== `object`) throw new TypeError(`Mutation hook options must be an object.`);
        const keyed = Object.hasOwn(options, `key`);
        if (keyed && !(source instanceof ReactiveMap || source instanceof ReactiveSet))
            throw new TypeError(`Keyed mutation hooks require a native map or set.`);
        const remove = addStateMutationCallback(source, callback, false, keyed ? { key: options.key } : null);
        const dispose = () => { assertOperationMutation(); assertOutsideStateTransaction(`Mutation hook registration`); return remove(); };
        dispose.dispose = dispose;
        return dispose;
    };
    const mutationRegistrations = (source, detail) => {
        const registry = stateMutationCallbacks.get(source);
        if (registry === undefined) return [];
        const result = [...registry.all.values()];
        const keyed = detail.kind === `mapSet` || detail.kind === `mapDelete` || detail.kind === `setAdd` || detail.kind === `setDelete`;
        if (keyed) {
            const selected = registry.keyed.get(detail.kind.startsWith(`map`) ? detail.key : detail.value);
            if (selected !== undefined) for (const registration of selected.values()) result.push(registration);
        }
        else for (const selected of registry.keyed.values())
            for (const registration of selected.values()) result.push(registration);
        if (result.length > 1) result.sort((a, b) => a.sequence - b.sequence);
        return result;
    };
    //Called after the complete affected graph has been invalidated. Descriptions
    //are retained at the write, so intermediate threshold crossings are not lost.
    const dispatchStateMutation = (source, detail) => {
        const budget = stateConsequenceBudget();
        if (++budget.mutationDepth > 100) { budget.mutationDepth--; throw new Error(`Mutation hook feedback loop exceeded 100 nested changes.`); }
        try {
            const called = new Set();
            for (const registration of mutationRegistrations(source, detail)) {
                const callback = registration.callback;
                if (!registration.isRegistered() || called.has(callback)) continue;
                if (consequencesSuppressed() && !registration.runWhileSuppressed) continue;
                called.add(callback);
                if (!consequencesSuppressed()) requireConsequenceStep(callback);
                operationResult(callback(detail));
            }
        }
        finally { budget.mutationDepth--; }
    };
    const publishStateMutation = source => {
        const pending = currentStateTransaction?.pendingMutations?.get(source);
        if (!pending?.length) return;
        const detail = pending.pop();
        if (!replayingStateChange) dispatchStateMutation(source, detail);
    };
    const queueStateMutationReplay = (source, detail) => {
        for (const registration of mutationRegistrations(source, detail)) {
            if (!registration.runWhileSuppressed || !registration.isRegistered()) continue;
            if (!deferStateOccurrenceBatch(registration.replay, [detail])) registration.replay([detail]);
        }
    };
    const scheduleConsequence = (key, callback) => {
        assertOperationMutation();
        requireOperationFunction(callback, `Transaction consequence`);
        if (key === null || key === undefined) throw new TypeError(`A consequence requires a stable key.`);
        if (consequencesSuppressed()) return false;
        if (currentStateTransaction === null)
            return transaction(() => scheduleConsequence(key, callback), { record: false }).result;
        const pending = currentStateTransaction.consequences ??= new Map();
        if (pending.has(key)) return false;
        pending.set(key, callback);
        return true;
    };
    const flushConsequences = () => {
        assertOperationMutation();
        const frame = currentStateTransaction;
        if (frame === null || frame.flushingConsequences || !frame.consequences?.size && !frame.rebaseReactions?.size) return;
        frame.flushingConsequences = true;
        try {
            while (frame.rebaseReactions?.size || frame.consequences?.size) {
                if (frame.rebaseReactions !== null) for (const reaction of frame.rebaseReactions) {
                    frame.rebaseReactions.delete(reaction);
                    reaction._evaluate(false);
                }
                const first = frame.consequences?.entries().next();
                if (!first || first.done) continue;
                const [key, callback] = first.value;
                frame.consequences.delete(key);
                requireConsequenceStep(key);
                operationResult(callback());
            }
        }
        finally { frame.flushingConsequences = false; }
    };
    const withoutConsequences = callback => {
        assertOperationMutation();
        requireOperationFunction(callback, `Consequence suppression body`);
        //Suppression chooses semantics, not ownership or atomicity. Construction
        //and snapshot registration may happen here; an existing transaction or
        //the caller's explicit restore boundary still supplies rollback.
        const reactions = new Set(), errors = [];
        let result;
        suppressedConsequenceFrames.push(reactions);
        try {
            try { result = operationResult(callback()); }
            catch (error) { errors.push(error); }
            for (const reaction of reactions) {
                try { reaction._evaluate(false); }
                catch (error) { errors.push(error); }
            }
        }
        finally { suppressedConsequenceFrames.pop(); }
        throwActionErrors(errors, `Consequence suppression or baseline restoration failed.`);
        return result;
    };

    const needsStateJournal = () => !replayingStateChange && currentStateTransaction !== null;
    const markStateMutation = source => {
        if (currentStateTransaction === null && !replayingStateChange && mutationVersions.has(source))
            mutationVersions.set(source, {});
    };
    const getMutationVersion = source => mutationVersions.get(source) ?? null;

    //Called after admission checks, immediately before changing the source.
    //Ordinary untracked writes do not allocate journal entries.
    const recordStateChange = (source, undo, redo, detail) => {
        if (replayingStateChange)
            return;

        const beforeVersion = getMutationVersion(source);
        const afterVersion = {};
        mutationVersions.set(source, afterVersion);
        if (currentStateTransaction !== null) {
            detail = Object.freeze(detail);
            currentStateTransaction.entries.push({ source, undo, redo, detail, beforeVersion, afterVersion });
            if (stateMutationCallbacks.has(source)) {
                const mutations = currentStateTransaction.pendingMutations ??= new Map();
                let pending = mutations.get(source);
                if (pending === undefined) mutations.set(source, pending = []);
                pending.push(detail);
            }
        }
    };

    const deferSnapshotDirty = group => {
        if (currentStateTransaction === null)
            return false;

        currentStateTransaction.dirty.add(group);
        return true;
    };
    const assertOutsideStateTransaction = operation => {
        if (currentStateTransaction !== null)
            throw new Error(`${operation} is not allowed during a state transaction.`);
    };
    const deferStateOccurrence = callback => {
        if (currentStateTransaction === null)
            return false;

        currentStateTransaction.events.push(callback);
        return true;
    };
    // Lifecycle reconciliation can be requested by many nested mutations. Its
    // stable callback runs once after the successful outer commit, while ordinary
    // occurrences retain their full count and order. Failed savepoints discard it.
    const deferStateOccurrenceOnce = callback => {
        if (currentStateTransaction === null)
            return false;

        const coalesced = currentStateTransaction.coalescedEvents ??= new Set();
        if (!coalesced.has(callback)) {
            coalesced.add(callback);
            currentStateTransaction.events.push(callback);
        }
        return true;
    };
    //Postcommit lifecycle batches coalesce only their explicitly supplied members.
    //Their payload belongs to the transaction frame, so failed savepoints cannot
    //leave stale work in an application-owned global pending collection.
    const deferStateOccurrenceBatch = (callback, values) => {
        if (currentStateTransaction === null) return false;
        const batches = currentStateTransaction.eventBatches ??= new Map();
        let event = batches.get(callback);
        if (event === undefined) {
            const batch = { callback, values: new Set() };
            event = () => callback(batch.values);
            stateOccurrenceBatches.set(event, batch);
            batches.set(callback, event);
            currentStateTransaction.events.push(event);
        }
        const batch = stateOccurrenceBatches.get(event);
        for (const value of values) batch.values.add(value);
        return true;
    };

    const copyPendingChanges = () => new Map([...pendingChangeCallbacks].map(([callback, variables]) => [callback, new Set(variables)]));
    const restorePendingChanges = pending => {
        pendingChangeCallbacks.clear();
        for (const [callback, variables] of pending) {
            //An explicitly removed observer must not be resurrected.
            const registered = new Set([...variables].filter(variable => variable._changeCallbacks?.has(callback)));
            if (registered.size)
                pendingChangeCallbacks.set(callback, registered);
        }
    };

    const replayStateEntry = (entry, reverse) => {
        const wasReplaying = replayingStateChange;
        replayingStateChange = true;
        try {
            (reverse ? entry.undo : entry.redo)();
            mutationVersions.set(entry.source, reverse ? entry.beforeVersion : entry.afterVersion);
            //Bindings installed after this journal was captured still need a
            //current baseline and committed notification after replay settles.
            queueStateMutationReplay(entry.source, entry.detail);
        }
        finally {
            replayingStateChange = wasReplaying;
        }
    };

    //#endregion Mutation journal infrastructure

    const createChangeJournal = Symbol(`createChangeJournal`);
    const journalEntries = new WeakMap();

    let ChangeJournal = class ChangeJournal {
        constructor(token, entries, dirtyGroups) {
            if (token !== createChangeJournal)
                throw new Error(`Change journals are produced by transactions.`);

            journalEntries.set(this, { entries, dirtyGroups });
            this._applied = true;
            //Expose ordered mutation descriptions without exporting executable
            //closures or copying live reference values into a persistence format.
            this.changes = Object.freeze(entries.map(entry => entry.detail));
        }

        get size() { return this.changes.length; }
        get applied() { return this._applied; }
        _replay(reverse) {
            assertOperationMutation();
            assertOutsideStateTransaction(`Journal replay`);
            if (this._applied !== reverse)
                throw new Error(reverse ? `Journal is already undone.` : `Journal is already applied.`);

            const { entries, dirtyGroups } = journalEntries.get(this);
            const ordered = reverse ? [...entries].reverse() : entries;
            //Validate every affected source first, including repeated writes to
            //the same source. Undoing a later journal restores the earlier token.
            const expected = new Map();
            for (const entry of ordered) {
                const version = expected.has(entry.source) ? expected.get(entry.source) : getMutationVersion(entry.source);
                if (version !== (reverse ? entry.afterVersion : entry.beforeVersion))
                    throw new Error(`Journal conflicts with a newer mutation.`);

                expected.set(entry.source, reverse ? entry.beforeVersion : entry.afterVersion);
            }

            for (const source of expected.keys()) assertInstanceMutation(source);
            return transaction(() => {
                for (const entry of ordered) {
                    //Record the replay's inverse before executing so a failed
                    //multi-source replay can be rolled back as a unit.
                    currentStateTransaction.entries.push(reverse ? {
                        source: entry.source, undo: entry.redo, redo: entry.undo, detail: entry.detail,
                        beforeVersion: entry.afterVersion, afterVersion: entry.beforeVersion
                    } : entry);
                    replayStateEntry(entry, reverse);
                }

                for (const group of dirtyGroups) {
                    if (!group.isDisposed)
                        group.markDirty();
                }

                this._applied = !reverse;
            }, { record: false }).journal;
        }
        undo = () => this._replay(true);
        redo = () => this._replay(false);
    };

    let TransactionCommitError = class TransactionCommitError extends AggregateError {
        constructor(receipt, errors) {
            super(errors, `Transaction committed, but notification callbacks failed.`);
            this.name = `TransactionCommitError`;
            this.receipt = receipt;
            this.committed = true;
        }
    };

    let TransactionRollbackError = class TransactionRollbackError extends AggregateError {
        constructor(errors) {
            super(errors, `Transaction rollback could not be completed.`);
            this.name = `TransactionRollbackError`;
            this.committed = false;
            this.rolledBack = false;
        }
    };

    //#region Synchronous transactions

    //Only tracked runtime mutations are reversible. User code must not perform
    //external IO or irreversible side effects in a transaction body.
    const transaction = (callback, { record = true, prepareCommit = null, onCommit = null } = {}) => {
        assertOperationMutation();
        requireOperationFunction(callback, `Transaction body`);
        if (typeof record !== `boolean`)
            throw new TypeError(`Transaction record option must be boolean.`);

        const parent = currentStateTransaction;
        if (prepareCommit !== null || onCommit !== null) {
            if (prepareCommit !== null)
                requireOperationFunction(prepareCommit, `Commit preparation callback`);

            if (onCommit !== null)
                requireOperationFunction(onCommit, `Logical commit callback`);

            if (parent !== null)
                throw new Error(`Commit callbacks belong to the outer transaction.`);
        }

        const frame = { entries: [], dirty: new Set(), events: [], coalescedEvents: null, eventBatches: null, invalidated: new Set(), pending: copyPendingChanges(),
            parent, consequences: null, pendingMutations: null, rebaseReactions: null,
            consequenceBudget: null, flushingConsequences: false };
        const resume = pauseNotifications();
        currentStateTransaction = frame;
        let result;
        let prepared;
        let succeeded = false;
        let rollbackFailed = false;
        const errors = [];
        try {
            result = operationResult(callback());
            if (parent === null) flushConsequences();
            if (prepareCommit !== null)
                prepared = operationResult(prepareCommit(Object.freeze({ result, groups: Object.freeze([...frame.dirty]) })));

            succeeded = true;
        }
        catch (error) {
            errors.push(error);
            for (let index = frame.entries.length - 1; index >= 0; index--) {
                try {
                    replayStateEntry(frame.entries[index], true);
                }
                catch (rollbackError) {
                    rollbackFailed = true;
                    errors.push(rollbackError);
                }
            }

            //A tentative rule read may have switched branches. Reconnect the
            //restored branch without executing its effects or creating a journal.
            if (frame.rebaseReactions !== null) for (const reaction of frame.rebaseReactions) {
                try { reaction._rebaseAfterRollback(); }
                catch (error) { rollbackFailed = true; errors.push(error); }
            }

            if (errors.length === 1) {
                restorePendingChanges(frame.pending);
                for (const variable of frame.invalidated) {
                    if (variable._isLinked && !variable._isValid)
                        variable._rearmedAfterRollback = true;
                }
            }
            else {
                //A broken custom inverse may have left a partial change. Keep
                //the resulting invalidations and persist affected state.
                if (parent !== null) {
                    for (const group of frame.dirty) {
                        parent.dirty.add(group);
                    }
                }
            }
        }
        finally {
            currentStateTransaction = parent;
            if (parent !== null) {
                for (const variable of frame.invalidated) {
                    parent.invalidated.add(variable);
                }
            }
        }

        let journal = null;
        if (succeeded) {
            if (parent !== null) {
                //Do not spread unbounded journals into function arguments.
                for (const entry of frame.entries) {
                    parent.entries.push(entry);
                }

                for (const group of frame.dirty) {
                    parent.dirty.add(group);
                }

                if (frame.consequences !== null) {
                    const pending = parent.consequences ??= new Map();
                    for (const [key, callback] of frame.consequences)
                        if (!pending.has(key)) pending.set(key, callback);
                }
                if (frame.rebaseReactions !== null) {
                    const reactions = parent.rebaseReactions ??= new Set();
                    for (const reaction of frame.rebaseReactions) reactions.add(reaction);
                }

                for (const event of frame.events) {
                    const eventBatch = stateOccurrenceBatches.get(event);
                    if (eventBatch !== undefined) {
                        const batches = parent.eventBatches ??= new Map();
                        const existing = batches.get(eventBatch.callback);
                        if (existing !== undefined) {
                            const values = stateOccurrenceBatches.get(existing).values;
                            for (const value of eventBatch.values) values.add(value);
                            continue;
                        }
                        batches.set(eventBatch.callback, event);
                    }
                    if (frame.coalescedEvents?.has(event)) {
                        const coalesced = parent.coalescedEvents ??= new Set();
                        if (coalesced.has(event)) continue;
                        coalesced.add(event);
                    }
                    parent.events.push(event);
                }
            }
            else {
                if (record)
                    journal = new ChangeJournal(createChangeJournal, frame.entries, frame.dirty);

                //Publish dirty records before any occurrence or UI observer.
                for (const group of frame.dirty) {
                    try {
                        group.markDirty();
                    }
                    catch (error) {
                        errors.push(error);
                    }
                }

                if (onCommit !== null) {
                    try {
                        //Capture the coherent committed records before observers
                        //can initiate another action. No asynchronous pause or IO.
                        operationResult(onCommit(Object.freeze({ result, journal, prepared, groups: Object.freeze([...frame.dirty]) })));
                    }
                    catch (error) {
                        errors.push(error);
                    }
                }

                for (const event of frame.events) {
                    try {
                        event();
                    }
                    catch (error) {
                        errors.push(error);
                    }
                }
            }
        }

        if (!succeeded && errors.length > 1 && parent === null) {
            for (const group of frame.dirty) {
                try {
                    group.markDirty();
                }
                catch (error) {
                    errors.push(error);
                }
            }
        }

        try {
            resume();
        }
        catch (error) {
            errors.push(error);
        }

        const receipt = Object.freeze({ result, journal });
        if (succeeded && errors.length)
            throw new TransactionCommitError(receipt, errors);

        if (rollbackFailed)
            throw new TransactionRollbackError(errors);

        throwActionErrors(errors, `Transaction and rollback failed.`);
        return receipt;
    };

    //Explicit reversible adapter for non-variable state. The caller owns its
    //validation, immutable capture and inverse; never use it for irreversible IO.
    const changeState = (source, { apply, revert, detail = {} } = {}) => {
        assertOperationMutation();
        if (source === null || typeof source !== `object` && typeof source !== `function`)
            throw new TypeError(`Reversible state requires an object identity.`);

        requireOperationFunction(apply, `State apply`);
        requireOperationFunction(revert, `State revert`);
        const forward = () => operationResult(apply());
        const backward = () => operationResult(revert());
        if (currentStateTransaction === null)
            return transaction(() => changeState(source, { apply, revert, detail })).result;

        recordStateChange(source, backward, forward, { ...detail, kind: `custom`, source });
        //Custom operations may themselves use the tracked APIs initially. Their
        //inverse must only manage the custom state, not independently journaled writes.
        const result = forward();
        publishStateMutation(source);
        return result;
    };

    //#endregion Synchronous transactions


    //An explicitly active domain rule, using the same lazy dependency graph as
    //presentation. A reaction is demand; constructing one does not acquire demand.
    let Reaction = class Reaction {
        constructor(name, query, effect, { type, equals = Object.is, fireImmediately = false } = {}) {
            requireOperationFunction(query, `Reaction query`);
            requireOperationFunction(effect, `Reaction effect`);
            requireOperationFunction(equals, `Reaction equality`);
            if (typeof fireImmediately !== `boolean`) throw new TypeError(`Reaction fireImmediately must be boolean.`);
            this.name = name;
            this._query = new DependentVariable(name, query, { type });
            this._query._consequenceReaction = this;
            this._effect = effect;
            this._equals = equals;
            this._fireImmediately = fireImmediately;
            this._active = false;
            this._reader = null;
            this._last = undefined;
            this._hasValue = false;
            this.isDisposed = false;
            this._run = () => this._evaluate(true);
        }
        get isActive() { return this._active; }
        _applyActive(active) {
            if (active === this._active) return;
            this._active = active;
            if (active) {
                this._query._addConsequenceDemand();
                this._reader = new ManualVariable(this._query);
                this._reader.value;
            }
            else {
                this._query._removeConsequenceDemand();
                this._reader.dispose();
                this._reader = null;
            }
        }
        activate() {
            assertOperationMutation();
            if (this.isDisposed) throw new Error(`Reaction has been disposed.`);
            if (this._active) return this;
            transaction(() => {
                changeState(this, { apply: () => this._applyActive(true), revert: () => this._applyActive(false), detail: { operation: `reactionActivate` } });
                this._evaluate(!consequencesSuppressed());
            }, { record: false });
            return this;
        }
        deactivate() {
            assertOperationMutation();
            if (!this._active) return this;
            changeState(this, { apply: () => this._applyActive(false), revert: () => this._applyActive(true), detail: { operation: `reactionDeactivate` } });
            return this;
        }
        _invalidated() {
            if (!this._active) return;
            if (replayingStateChange) {
                if (currentStateTransaction !== null) (currentStateTransaction.rebaseReactions ??= new Set()).add(this);
                return;
            }
            const suppressed = suppressedConsequenceFrames.at(-1);
            if (suppressed !== undefined) { suppressed.add(this); return; }
            scheduleConsequence(this, this._run);
        }
        _evaluate(applyEffect) {
            if (!this._active) return;
            const value = this._reader.value;
            const previous = this._last;
            const hadValue = this._hasValue;
            const equal = hadValue && readOperationCalculation(() => this._equals(value, previous), VariableType.BOOLEAN);
            if (!equal || !hadValue) {
                changeState(this, {
                    apply: () => { this._last = value; this._hasValue = true; },
                    revert: () => { this._last = previous; this._hasValue = hadValue; },
                    detail: { operation: `reactionValue`, before: previous, after: value }
                });
                if (applyEffect && !consequencesSuppressed() && (hadValue || this._fireImmediately))
                    operationResult(this._effect(value, previous, this));
            }
        }
        _rebaseAfterRollback() {
            if (!this._active) return;
            //The journal already restored authoritative/effect state. Only repair
            //the query cache and its current branch's dependency registrations.
            this._last = this._reader.value;
            this._hasValue = true;
        }
        dispose() {
            assertOperationMutation();
            assertOutsideStateTransaction(`Reaction disposal`);
            if (this.isDisposed) return;
            this._applyActive(false);
            this.isDisposed = true;
            this._effect = null;
        }
    };


    //#region Snapshot ownership and read-only boundaries

    const snapshotBindings = new WeakMap();

    const requireSnapshotId = id => {
        if (typeof id !== `string` || id.trim() === `` || id.trim() !== id)
            throw new TypeError(`Snapshot IDs must be nonempty trimmed strings.`);

        return id;
    };

    const assertSnapshotMutation = () => {
        if (currentCalculation !== null)
            throw new Error(`Cannot modify snapshot registrations or state during a calculation.`);
    };

    const snapshotCalculation = {
        _registerInputVariable(variable) {
            if (variable instanceof DependentVariable)
                throw new Error(`Capture authoritative state, not calculated variables.`);
        }
    };
    const snapshotRead = callback => {
        assertSnapshotMutation();
        currentCalculation = snapshotCalculation;
        try {
            return operationResult(callback());
        }
        finally {
            currentCalculation = null;
        }
    };

    //Only library-owned deeply immutable values can bypass a detached copy.
    //A shallow-frozen record may still contain mutable objects.
    const ownSnapshotValue = value => {
        if (typeof value !== `function` && (value === null || typeof value !== `object` || isLibraryValue(value) && Object.isFrozen(value)))
            return value;

        return freezeOwnedValue(cloneOwnedValue(value));
    };
    const prepareSnapshotValue = (value, prepare) => {
        const copy = cloneOwnedValue(value);
        return prepare === null ? copy : operationResult(prepare(copy));
    };

    const markSnapshotBindings = source => {
        const groups = snapshotBindings.get(source);
        if (groups !== undefined) {
            for (const group of groups.keys()) {
                group.markDirty();
            }
        }

        //Instance fields directly mark their owner's small record.
        const parent = source._snapshotChangeSource;
        if (parent !== undefined) {
            const owners = snapshotBindings.get(parent);
            if (owners !== undefined) {
                for (const group of owners.keys()) {
                    if (!groups?.has(group))
                        group.markDirty();
                }
            }
        }
    };

    const addSnapshotBinding = (source, group) => {
        let groups = snapshotBindings.get(source);
        if (groups === undefined) {
            groups = new Map();
            snapshotBindings.set(source, groups);
        }

        groups.set(group, (groups.get(group) ?? 0) + 1);
        //Composite owners forward explicit snapshot registrations to native
        //bound state, so dirty groups are known before transaction preparation.
        for (const child of source._snapshotForwardSources ?? [])
            addSnapshotBinding(child, group);
    };
    const removeSnapshotBinding = (source, group) => {
        for (const child of source._snapshotForwardSources ?? [])
            removeSnapshotBinding(child, group);
        const groups = snapshotBindings.get(source);
        const count = groups.get(group);
        if (count === 1) {
            groups.delete(group);
        }
        else {
            groups.set(group, count - 1);
        }

        if (groups.size === 0)
            snapshotBindings.delete(source);
    };

    const requireSnapshotFields = (value, fields) => {
        if (value === null || typeof value !== `object` || Array.isArray(value) || ![null, Object.prototype].includes(Object.getPrototypeOf(value)) ||
            Reflect.ownKeys(value).length !== fields.length || fields.some(key => !Object.hasOwn(Object.getOwnPropertyDescriptor(value, key) ?? {}, `value`)))
            throw new TypeError(`Snapshot fields must match the declared record.`);

        return value;
    };

    const registerSnapshotOption = (source, option) => {
        if (option === undefined)
            return;

        if (option === null || typeof option !== `object` || Reflect.ownKeys(option).length !== 2 || !(option.group instanceof SnapshotGroup) || !Object.hasOwn(option, `id`))
            throw new TypeError(`Snapshot registration requires { group, id }.`);

        option.group.track(option.id, source);
    };

    //#endregion Snapshot ownership and read-only boundaries

    const ownedSnapshotReader = Symbol(`ownedSnapshotReader`);

    const requireContextSnapshotAdapter = adapter => {
        if (adapter !== null && (typeof adapter?.capture !== `function` || typeof adapter.restore !== `function`))
            throw new TypeError(`Context snapshots require capture and restore functions.`);

        return adapter;
    };
    const captureContextSnapshot = (adapter, value) => adapter === null ? value : operationResult(adapter.capture(value));
    const restoreContextSnapshot = (adapter, value) => adapter === null ? value : operationResult(adapter.restore(value));

    let SnapshotHelper = class SnapshotHelper {
        constructor(id, { get, set, prepare = null, type = null, codec = null, reversible = false } = {}, token) {
            requireSnapshotId(id);
            requireOperationFunction(get, `Snapshot getter`);
            requireOperationFunction(set, `Snapshot setter`);
            if (prepare !== null)
                requireOperationFunction(prepare, `Snapshot preparation`);

            if (type !== null)
                requireVariableType(type);

            if (codec !== null && (typeof codec.encode !== `function` || typeof codec.decode !== `function`))
                throw new TypeError(`Snapshot codec requires encode and decode methods.`);

            if (typeof reversible !== `boolean`)
                throw new TypeError(`Snapshot reversible option must be boolean.`);

            Object.defineProperties(this, {
                id: { value: id, enumerable: true },
                type: { value: type, enumerable: true },
                codec: { value: codec },
                _reversible: { value: reversible },
                _get: { value: get },
                _set: { value: set },
                _prepare: { value: prepare },
                _ownedReader: { value: token === ownedSnapshotReader }
            });
        }
        _capture() {
            const value = operationResult(this._get());
            return this._ownedReader ? value : ownSnapshotValue(value);
        }
        capture() {
            return snapshotRead(() => this._capture());
        }
        _stage(value) {
            const staged = prepareSnapshotValue(value, this._prepare);
            return this.type === null ? staged : normalizeVariableValue(this.type, staged);
        }
        _apply(value) {
            return operationResult(this._set(value));
        }
        validate(value) {
            snapshotRead(() => this._stage(value));
            return value;
        }
        restore(value) {
            const staged = snapshotRead(() => this._stage(value));
            return transaction(() => withoutConsequences(() => this._apply(staged)), { record: false }).result;
        }
    };

    //#region Built-in adapters for stored variables and collections

    const snapshotCollectionArray = value => {
        if (!Array.isArray(value))
            throw new TypeError(`A collection snapshot must be an Array.`);

        //Sparse arrays and extra properties are not valid collection snapshots.
        if (Reflect.ownKeys(value).length !== value.length + 1)
            throw new TypeError(`Collection snapshots must be dense arrays.`);

        for (let index = 0; index < value.length; index++) {
            if (!Object.hasOwn(value, index))
                throw new TypeError(`Collection snapshots must be dense arrays.`);
        }

        return value;
    };
    const snapshotMapEntries = value => {
        const entries = snapshotCollectionArray(value);
        const keys = new Set();
        for (const entry of entries) {
            if (!Array.isArray(entry) || entry.length !== 2 || !Object.hasOwn(entry, 0) || !Object.hasOwn(entry, 1))
                throw new TypeError(`Map snapshots require key/value pairs.`);

            const key = entry[0];
            if (key !== null && (typeof key === `object` || typeof key === `function`))
                throw new TypeError(`Automatic map snapshots require stable primitive keys. Use a custom helper for object references.`);

            if (keys.has(key))
                throw new TypeError(`Map snapshots cannot contain duplicate keys.`);

            keys.add(key);
        }

        return entries;
    };

    const snapshotRevisionSource = source => {
        if (source instanceof DocumentMutationSource)
            return source.document._revision;

        if (source instanceof Variable)
            return source;

        if (source instanceof ReactiveCollectionBase)
            return source._revision;

        throw new TypeError(`Snapshot change sources must be stored Variables or reactive collections.`);
    };

    const createSnapshotSourceHelper = (id, source) => {
        if (source instanceof Variable) {
            const owned = source instanceof ValueVariable;
            const helper = new SnapshotHelper(id, {
                get: () => source.value,
                type: source.valueType,
                reversible: true,
                prepare: value => {
                    if (source._isNotifying || source._mutating)
                        throw new Error(`Cannot restore a variable during its mutation or notification.`);

                    return normalizeVariableValue(source.valueType, value);
                },
                set: value => { source.value = value; }
            }, owned ? ownedSnapshotReader : undefined);
            return helper;
        }

        if (source instanceof ReactiveCollectionBase) {
            let get;
            let prepare;
            let set;
            if (source instanceof ReactiveList) {
                get = () => source.toArray();
                prepare = snapshotCollectionArray;
                set = value => source.replace(value);
            }
            else if (source instanceof ReactiveMap) {
                get = () => snapshotMapEntries([...source]);
                prepare = snapshotMapEntries;
                set = value => source.replace(value);
            }
            else if (source instanceof ReactiveSet) {
                get = () => [...source];
                prepare = value => {
                    const values = snapshotCollectionArray(value);
                    if (new Set(values).size !== values.length)
                        throw new TypeError(`Set snapshots cannot contain duplicate values.`);

                    return values;
                };
                set = value => source.replace(value);
            }
            else {
                throw new TypeError(`Unknown reactive collection. Provide a custom SnapshotHelper.`);
            }

            const helper = new SnapshotHelper(id, {
                get,
                reversible: true,
                prepare: value => {
                    if (source._revision._isNotifying)
                        throw new Error(`Cannot restore a collection during its notification.`);

                    return prepare(value);
                },
                set
            });
            return helper;
        }

        throw new TypeError(`Track a stored Variable or reactive collection, or provide a custom SnapshotHelper.`);
    };

    //#endregion Built-in adapters for stored variables and collections


    const createSnapshotGroup = Symbol(`createSnapshotGroup`);
    const createStateSnapshot = Symbol(`createStateSnapshot`);
    const snapshotOwners = new WeakMap();
    const snapshotCodecs = new WeakMap();

    let StateSnapshot = class StateSnapshot {
        constructor(token, owner, records, codecs) {
            if (token !== createStateSnapshot)
                throw new Error(`State snapshots are captured by a SnapshotManager.`);

            Object.defineProperty(this, `records`, { value: Object.freeze(records), enumerable: true });
            snapshotOwners.set(this, owner._identity);
            snapshotCodecs.set(this, codecs);
            Object.freeze(this);
        }
        get size() { return this.records.length; }
        get empty() { return this.records.length === 0; }
    };

    let SnapshotGroup = class SnapshotGroup {
        constructor(token, manager, id) {
            if (token !== createSnapshotGroup)
                throw new Error(`Create snapshot groups through a SnapshotManager.`);

            Object.defineProperties(this, {
                id: { value: requireSnapshotId(id), enumerable: true },
                manager: { value: manager }
            });
            this._helpers = new Map();
            this._sources = new Map();
            this._revision = 0n;
            this._published = false;
            this._disposed = false;
        }

        get revision() { return this._revision; }
        get size() { return this._helpers.size; }
        get dirty() { return this.manager._dirty.get(this.id)?.revision === this._revision; }
        get isDisposed() { return this._disposed; }
        _assertLive() {
            if (this._disposed)
                throw new Error(`Snapshot group has been removed.`);
        }
        markDirty() {
            assertSnapshotMutation();
            this._assertLive();
            if (!deferSnapshotDirty(this))
                this.manager._mark(this);

            return this;
        }
        add(helper, { sources = [] } = {}) {
            this.manager._assertRegistration();
            this._assertLive();
            if (!(helper instanceof SnapshotHelper))
                throw new TypeError(`Expected a SnapshotHelper.`);

            if (this._helpers.has(helper.id))
                throw new Error(`Duplicate snapshot helper ID: ${helper.id}`);

            if (!Array.isArray(sources))
                throw new TypeError(`Snapshot change sources must be an Array.`);

            const revisionSources = [...new Set(sources.map(snapshotRevisionSource))];
            this._helpers.set(helper.id, helper);
            this._sources.set(helper.id, revisionSources);
            for (const source of revisionSources) {
                addSnapshotBinding(source, this);
            }

            this.markDirty();
            return helper;
        }
        track(id, source) {
            this.manager._assertRegistration();
            this._assertLive();
            if (typeof source?.createSnapshotHelper === `function`)
                return this.add(source.createSnapshotHelper(id), { sources: source.snapshotSources });

            const helper = createSnapshotSourceHelper(id, source);
            return this.add(helper, { sources: [source] });
        }
        remove(id, expectedHelper = undefined) {
            this.manager._assertRegistration();
            this._assertLive();
            if (expectedHelper !== undefined && this._helpers.get(id) !== expectedHelper)
                return false;

            if (!this._helpers.delete(id))
                return false;

            for (const source of this._sources.get(id)) {
                removeSnapshotBinding(source, this);
            }

            this._sources.delete(id);

            this.markDirty();
            return true;
        }
        _detach() {
            for (const sources of this._sources.values()) {
                for (const source of sources) {
                    removeSnapshotBinding(source, this);
                }
            }

            this._sources.clear();
            this._helpers.clear();
            this._disposed = true;
        }
        _capture() {
            const values = Object.create(null);
            for (const [id, helper] of this._helpers) {
                values[id] = helper._capture();
            }

            return Object.freeze({ id: this.id, revision: this.revision, deleted: false, values: Object.freeze(values) });
        }
        _stage(values) {
            if (values === null || typeof values !== `object` || Array.isArray(values))
                throw new TypeError(`Snapshot group values must be a record.`);

            const prototype = Object.getPrototypeOf(values);
            if (prototype !== null && prototype !== Object.prototype)
                throw new TypeError(`Snapshot group values must be a plain record.`);

            const keys = Reflect.ownKeys(values);
            if (keys.length !== this._helpers.size || keys.some(id => !this._helpers.has(id)))
                throw new Error(`Snapshot group fields do not match registered helpers: ${this.id}`);

            return [...this._helpers].map(([id, helper]) => {
                const descriptor = Object.getOwnPropertyDescriptor(values, id);
                if (!Object.hasOwn(descriptor, `value`))
                    throw new TypeError(`Snapshot fields cannot contain accessors.`);

                return { helper, value: helper._stage(descriptor.value) };
            });
        }
    };

    let SnapshotManager = class SnapshotManager {
        constructor() {
            this._identity = Symbol(`SnapshotManager`);
            this._groups = new Map();
            //Only changed groups are indexed here; ready excludes current revisions
            //already handed to an outstanding save. Older revisions never hide newer ones.
            this._dirty = new Map();
            this._ready = new Set();
            this._pending = new Set();
            this._revision = 0n;
            this._restoring = false;
            this._disposed = false;
        }

        get size() { return this._groups.size; }
        get dirtyCount() { return this._dirty.size; }
        get readyCount() { return this._ready.size; }
        get pendingCount() { return this._pending.size; }
        get isDisposed() { return this._disposed; }
        _assertLive() {
            assertSnapshotMutation();
            if (this._disposed)
                throw new Error(`Snapshot manager has been disposed.`);
        }
        _assertRegistration() {
            this._assertLive();
            assertOutsideStateTransaction(`Snapshot registration`);
            if (this._restoring)
                throw new Error(`Cannot change registrations while restoring snapshots.`);
        }
        _assertCapture() {
            this._assertLive();
            assertOutsideStateTransaction(`Snapshot capture/settlement`);
            if (this._restoring)
                throw new Error(`Cannot capture or settle saves while restoring snapshots.`);
        }
        _mark(group) {
            group._revision = ++this._revision;
            this._dirty.set(group.id, { revision: group.revision, group });
            this._ready.add(group.id);
        }
        createGroup(id) {
            this._assertRegistration();
            requireSnapshotId(id);
            if (this._groups.has(id))
                throw new Error(`Duplicate snapshot group ID: ${id}`);

            const group = new SnapshotGroup(createSnapshotGroup, this, id);
            this._groups.set(id, group);
            group.markDirty();
            return group;
        }
        getGroup(id) {
            return this._groups.get(id);
        }
        _discardUnpublishedGroup(group) {
            this._assertRegistration();
            if (this._groups.get(group.id) !== group || group._published)
                throw new Error(`Cannot discard a published snapshot group.`);

            group._detach();
            this._groups.delete(group.id);
            this._dirty.delete(group.id);
            this._ready.delete(group.id);
        }
        removeGroup(id) {
            this._assertRegistration();
            const group = this._groups.get(id);
            if (group === undefined)
                return false;

            group._detach();
            this._groups.delete(id);
            //Deleting an object is also a persisted record change. Keep its
            //tombstone until the specific deletion revision is acknowledged.
            const revision = ++this._revision;
            this._dirty.set(id, { revision, group: null });
            this._ready.add(id);
            return true;
        }

        //#region Selective capture

        _ids(groups) {
            if (groups === null || typeof groups === `string` || typeof groups?.[Symbol.iterator] !== `function`)
                throw new TypeError(`Expected an iterable of snapshot groups or group IDs.`);

            const ids = new Set();
            for (const entry of groups) {
                let id = entry;
                if (entry instanceof SnapshotGroup) {
                    if (this._groups.get(entry.id) !== entry)
                        throw new Error(`Snapshot group does not belong to this manager or has been removed.`);

                    id = entry.id;
                }

                ids.add(requireSnapshotId(id));
            }

            return ids;
        }
        _capture(ids) {
            return snapshotRead(() => {
                const records = [];
                const codecs = new Map();
                for (const id of ids) {
                    const group = this._groups.get(id);
                    if (group !== undefined) {
                        records.push(group._capture());
                        for (const helper of group._helpers.values()) {
                            if (helper.codec !== null) {
                                let fields = codecs.get(id);
                                if (fields === undefined) {
                                    fields = new Map();
                                    codecs.set(id, fields);
                                }

                                fields.set(helper.id, helper.codec);
                            }
                        }
                    }
                    else {
                        const tombstone = this._dirty.get(id);
                        if (tombstone === undefined || tombstone.group !== null)
                            throw new Error(`Unknown snapshot group: ${id}`);

                        records.push(Object.freeze({ id, revision: tombstone.revision, deleted: true }));
                    }
                }

                return new StateSnapshot(createStateSnapshot, this, records, codecs);
            });
        }
        captureGroups(groups) {
            this._assertCapture();
            return this._capture(this._ids(groups));
        }
        captureDirty() {
            this._assertCapture();
            return this._capture(this._dirty.keys());
        }
        captureAll() {
            this._assertCapture();
            return this._capture(new Set([...this._groups.keys(), ...this._dirty.keys()]));
        }

        //#endregion Selective capture

        //#region Independent in-flight saves

        _prepareTransactionSave(groups) {
            this._assertLive();
            if (currentStateTransaction === null || this._restoring)
                throw new Error(`Prepare a commit snapshot only in an active transaction.`);

            const ids = new Set(this._ready);
            for (const group of groups) {
                if (group.manager !== this || this._groups.get(group.id) !== group)
                    throw new Error(`A durable transaction cannot span multiple snapshot managers.`);

                ids.add(group.id);
            }

            return this._capture(ids);
        }
        _finalizeTransactionSave(prepared) {
            this._assertCapture();
            //The captured data were validated before logical commit. Publish the
            //new committed revisions without reading any live helper a second time.
            const records = prepared.records.map(record => {
                const dirty = this._dirty.get(record.id);
                if (dirty === undefined || !this._ready.has(record.id))
                    throw new Error(`Prepared commit lost its dirty registration: ${record.id}`);

                return Object.freeze({ ...record, revision: dirty.revision });
            });
            const snapshot = new StateSnapshot(createStateSnapshot, this, records, snapshotCodecs.get(prepared));
            this._registerPending(snapshot);
            return snapshot;
        }
        _registerPending(snapshot) {
            if (!snapshot.empty) {
                this._pending.add(snapshot);
                for (const record of snapshot.records) {
                    if (!record.deleted)
                        this._groups.get(record.id)._published = true;

                    this._ready.delete(record.id);
                }
            }
        }
        beginSave(groups) {
            this._assertCapture();
            const ids = groups === undefined ? this._ready : this._ids(groups);
            const selected = [];
            for (const id of ids) {
                if (!this._groups.has(id) && !this._dirty.has(id))
                    throw new Error(`Unknown snapshot group: ${id}`);

                if (this._ready.has(id))
                    selected.push(id);
            }

            const snapshot = this._capture(selected);
            this._registerPending(snapshot);
            return snapshot;
        }
        _settle(snapshot, success) {
            this._assertCapture();
            if (!(snapshot instanceof StateSnapshot) || snapshotOwners.get(snapshot) !== this._identity)
                throw new TypeError(`Snapshot was not captured by this manager.`);

            if (!this._pending.delete(snapshot))
                return false;

            for (const record of snapshot.records) {
                const current = this._dirty.get(record.id);
                if (current?.revision !== record.revision)
                    continue;

                if (success) {
                    this._dirty.delete(record.id);
                    this._ready.delete(record.id);
                }
                else {
                    this._ready.add(record.id);
                }
            }

            return true;
        }
        completeSave(snapshot) {
            return this._settle(snapshot, true);
        }
        failSave(snapshot) {
            return this._settle(snapshot, false);
        }

        //#endregion Independent in-flight saves

        //#region Staged restoration

        restore(snapshot, { clean = false } = {}) {
            this._assertRegistration();
            if (typeof clean !== `boolean`)
                throw new TypeError(`clean must be a boolean.`);

            if (clean && this._pending.size)
                throw new Error(`Cannot mark loaded values clean while saves are pending.`);

            const records = snapshot instanceof StateSnapshot ? snapshot.records : snapshot;
            if (!Array.isArray(records))
                throw new TypeError(`Expected a StateSnapshot or array of snapshot records.`);

            //Prepare every selected field before changing any live value. Records
            //address stable IDs, not the order in which objects were constructed.
            const plans = snapshotRead(() => {
                const seen = new Set();
                return records.map(record => {
                    if (record === null || typeof record !== `object` || Array.isArray(record) || ![null, Object.prototype].includes(Object.getPrototypeOf(record)))
                        throw new TypeError(`Restoration requires plain group records.`);

                    const fields = Reflect.ownKeys(record);
                    if (fields.some(key => ![`id`, `revision`, `deleted`, `values`].includes(key) || !Object.hasOwn(Object.getOwnPropertyDescriptor(record, key), `value`)) ||
                        !Object.hasOwn(record, `id`) || !Object.hasOwn(record, `values`) || Object.hasOwn(record, `deleted`) && record.deleted !== false)
                        throw new TypeError(`Restoration requires live group records, not deletion tombstones or unknown fields.`);

                    const id = requireSnapshotId(record.id);
                    if (seen.has(id))
                        throw new Error(`Duplicate restored group: ${id}`);

                    seen.add(id);
                    const group = this._groups.get(id);
                    if (group === undefined)
                        throw new Error(`Unknown restored group: ${id}`);

                    return { group, values: group._stage(record.values) };
                });
            });

            this._restoring = true;
            try {
                return batch(() => {
                    try {
                        transaction(() => withoutConsequences(() => {
                            for (const plan of plans) {
                                plan.group.markDirty();
                                for (const entry of plan.values) {
                                    entry.helper._apply(entry.value);
                                }
                            }
                        }), { record: false });
                    }
                    catch (error) {
                        //Tracked writes are rolled back. Untrusted custom setters
                        //may have changed state outside the journal; keep such groups dirty.
                        for (const plan of plans) {
                            if (plan.values.some(entry => !entry.helper._reversible))
                                plan.group.markDirty();
                        }

                        throw error;
                    }

                    //Mark clean before releasing notifications: subsequent writes
                    //by observers must receive a new dirty revision.
                    if (clean) {
                        for (const { group } of plans) {
                            group._published = true;
                            this._dirty.delete(group.id);
                            this._ready.delete(group.id);
                        }
                    }

                    return plans.length;
                });
            }
            finally {
                this._restoring = false;
            }
        }
        dispose = () => {
            assertSnapshotMutation();
            if (this._disposed)
                return;

            assertOutsideStateTransaction(`Snapshot manager disposal`);
            if (this._restoring)
                throw new Error(`Cannot dispose a snapshot manager while restoring.`);

            for (const group of this._groups.values()) {
                group._detach();
            }

            this._groups.clear();
            this._dirty.clear();
            this._ready.clear();
            this._pending.clear();
            this._disposed = true;
        };

        //#endregion Staged restoration
    };


    //#region Portable typed values

    const encodeSnapshotValue = (value, ancestors = new Set()) => {
        if (value === null || typeof value === `boolean` || typeof value === `string`)
            return value;

        if (typeof value === `number`) {
            if (!Number.isFinite(value))
                throw new TypeError(`Nonfinite numbers are not portable snapshot values.`);

            return Object.is(value, -0) ? [`negativeZero`] : value;
        }

        if (value === undefined)
            return [`undefined`];

        if (typeof value === `bigint`)
            return [`bigint`, value.toString()];

        if (value instanceof FractionBase)
            return [value instanceof BigFraction ? `bigFraction` : `fraction`, String(value.numerator), String(value.denominator)];

        if (value instanceof BigNumber)
            return [`bigNumber`, value.significand, value.exponent];

        if (value instanceof Color)
            return [`color`, value.uint];

        if (value instanceof Point)
            return [`point`, encodeSnapshotValue(value.x), encodeSnapshotValue(value.y)];

        if (typeof value !== `object` || ancestors.has(value))
            throw new TypeError(`Snapshot wire values must be supported acyclic data.`);

        ancestors.add(value);
        try {
            if (Array.isArray(value)) {
                snapshotCollectionArray(value);
                return [`array`, value.map(item => encodeSnapshotValue(item, ancestors))];
            }

            if (![null, Object.prototype].includes(Object.getPrototypeOf(value)))
                throw new TypeError(`Reference classes require an explicit snapshot codec.`);

            const entries = [];
            for (const key of Reflect.ownKeys(value)) {
                const descriptor = Object.getOwnPropertyDescriptor(value, key);
                if (typeof key !== `string` || !descriptor.enumerable || !Object.hasOwn(descriptor, `value`))
                    throw new TypeError(`Portable records require enumerable string data fields.`);

                entries.push([key, encodeSnapshotValue(descriptor.value, ancestors)]);
            }

            return [`record`, Object.getPrototypeOf(value) === null, entries];
        }
        finally {
            ancestors.delete(value);
        }
    };

    const snapshotIntegerText = value => {
        if (typeof value !== `string` || !/^(?:0|-?[1-9][0-9]*)$/.test(value))
            throw new TypeError(`Invalid portable integer text.`);

        return BigInt(value);
    };
    const decodeSnapshotValue = value => {
        if (value === null || typeof value === `boolean` || typeof value === `string` || typeof value === `number` && Number.isFinite(value))
            return value;

        if (!Array.isArray(value))
            throw new TypeError(`Invalid portable snapshot value.`);

        const [tag, a, b] = value;
        if (value.length === 1) {
            if (tag === `undefined`)
                return undefined;

            if (tag === `negativeZero`)
                return -0;
        }

        if (value.length === 2) {
            if (tag === `bigint`)
                return snapshotIntegerText(a);

            if (tag === `color` && Number.isSafeInteger(a) && a >= 0 && a <= 0xffffffff)
                return Color.fromUInt(a).freeze();

            if (tag === `array`)
                return snapshotCollectionArray(a).map(decodeSnapshotValue);
        }

        if (value.length === 3) {
            if (tag === `fraction` || tag === `bigFraction`) {
                const n = snapshotIntegerText(a);
                const d = snapshotIntegerText(b);
                if (d <= 0n)
                    throw new RangeError(`Portable fraction denominator must be positive.`);

                const result = tag === `bigFraction` ? new BigFraction(n, d) : new Fraction(Number(n), Number(d));
                if (String(result.numerator) !== a || String(result.denominator) !== b)
                    throw new TypeError(`Portable fractions must be normalized and representable.`);

                return result;
            }

            if (tag === `bigNumber` && typeof a === `number` && Number.isFinite(a) && Number.isSafeInteger(b)) {
                const result = new BigNumber(a, b);
                if (result.significand !== a || result.exponent !== b)
                    throw new TypeError(`Portable BigNumbers must be normalized.`);

                return result.freeze();
            }

            if (tag === `point`)
                return new Point(decodeSnapshotValue(a), decodeSnapshotValue(b)).freeze();

            if (tag === `record` && typeof a === `boolean`) {
                const record = a ? Object.create(null) : {};
                for (const entry of snapshotCollectionArray(b)) {
                    if (!Array.isArray(entry) || entry.length !== 2 || typeof entry[0] !== `string` || Object.hasOwn(record, entry[0]))
                        throw new TypeError(`Invalid or duplicate portable record field.`);

                    Object.defineProperty(record, entry[0], { value: decodeSnapshotValue(entry[1]), enumerable: true, writable: true, configurable: true });
                }

                return record;
            }
        }

        throw new TypeError(`Unknown or malformed portable snapshot value.`);
    };

    //#endregion Portable typed values

    //An explicit graph of the existing portable value domain, for continuation
    //locals and other application-owned records whose aliases carry meaning. This
    //does not discover runtime objects, callbacks, or global state automatically.
    const snapshotGraphRecordPrototype = value => {
        const prototype=Object.getPrototypeOf(value);
        if(prototype!==null&&prototype!==Object.prototype&&Object.getPrototypeOf(prototype)!==null)
            throw new TypeError(`Reference classes require an explicit snapshot codec.`);
        return prototype;
    };
    const snapshotGraphDataValue = (owner,key,array=false) => {
        const descriptor=Object.getOwnPropertyDescriptor(owner,key);
        if((!array&&typeof key!==`string`)||!descriptor?.enumerable||!Object.hasOwn(descriptor,`value`))
            throw new TypeError(array?`Portable arrays require enumerable data elements.`:`Portable records require enumerable string data fields.`);
        return descriptor.value;
    };
    const encodeSnapshotGraph = root => {
        const nodes=[], pending=[], identities=new Map();
        const reference=value=>{
            if(value===null||typeof value!==`object`)return [`value`,encodeSnapshotValue(value)];
            let index=identities.get(value);
            if(index===undefined){index=nodes.length;identities.set(value,index);nodes.push(null);pending.push(value);}
            return [`ref`,index];
        };
        const rootReference=reference(root);
        for(let index=0;index<pending.length;index++){
            const value=pending[index];
            if(Array.isArray(value)){
                snapshotCollectionArray(value);
                const items=[];
                for(let item=0;item<value.length;item++)items.push(reference(snapshotGraphDataValue(value,item,true)));
                nodes[index]=[`array`,items];
            }else if(value instanceof FractionBase||value instanceof BigNumber||value instanceof Color||value instanceof Point){
                nodes[index]=[`atom`,encodeSnapshotValue(value)];
            }else{
                const prototype=snapshotGraphRecordPrototype(value);
                const entries=[];
                for(const key of Reflect.ownKeys(value))entries.push([key,reference(snapshotGraphDataValue(value,key))]);
                nodes[index]=[`record`,prototype===null,entries];
            }
        }
        return {format:`ReactionForge.ValueGraph`,version:1,root:rootReference,nodes};
    };
    //Owned in-memory copies do not need a wire table followed by validation of the
    //table we just produced. Reuse the same data admission and atom normalization,
    //while a single identity map preserves aliases and cycles in the cloned graph.
    const cloneSnapshotGraph = root => {
        const identities=new Map(),pending=[];
        const copy=value=>{
            if(value===null||typeof value!==`object`){encodeSnapshotValue(value,null);return value;}
            const existing=identities.get(value);
            if(existing!==undefined)return existing;
            let result;
            if(Array.isArray(value))result=new Array(value.length);
            else if(value instanceof FractionBase||value instanceof BigNumber||value instanceof Color||value instanceof Point){
                result=decodeSnapshotValue(encodeSnapshotValue(value));
                identities.set(value,result);return result;
            }else result=snapshotGraphRecordPrototype(value)===null?Object.create(null):{};
            identities.set(value,result);pending.push([value,result]);return result;
        };
        const result=copy(root);
        for(let index=0;index<pending.length;index++){
            const[value,target]=pending[index];
            if(Array.isArray(value)){
                snapshotCollectionArray(value);
                for(let item=0;item<value.length;item++)target[item]=copy(snapshotGraphDataValue(value,item,true));
            }else for(const key of Reflect.ownKeys(value))Object.defineProperty(target,key,{
                value:copy(snapshotGraphDataValue(value,key)),enumerable:true,writable:true,configurable:true
            });
        }
        return result;
    };
    const graphDataArray = value => {
        snapshotCollectionArray(value);
        for(let index=0;index<value.length;index++){
            const descriptor=Object.getOwnPropertyDescriptor(value,index);
            if(!descriptor?.enumerable||!Object.hasOwn(descriptor,`value`))
                throw new TypeError(`Value graph arrays require enumerable data elements.`);
        }
        return value;
    };
    const graphAtom = (payload, object) => {
        if(Array.isArray(payload)){
            graphDataArray(payload);
            const allowed=object?[`fraction`,`bigFraction`,`bigNumber`,`color`,`point`]:[`undefined`,`negativeZero`,`bigint`];
            if(!allowed.includes(payload[0]))throw new TypeError(`Invalid graph atom.`);
            if(payload[0]===`point`){
                for(let index=1;index<3;index++)if(Array.isArray(payload[index])){
                    const coordinate=graphDataArray(payload[index]);
                    if(coordinate.length!==1||coordinate[0]!==`negativeZero`)throw new TypeError(`Invalid point graph atom.`);
                }
            }
        }
        const value=decodeSnapshotValue(payload);
        if(object?!(value instanceof FractionBase||value instanceof BigNumber||value instanceof Color||value instanceof Point):value!==null&&typeof value===`object`)
            throw new TypeError(`Invalid graph atom.`);
        return value;
    };
    const decodeSnapshotGraph = payload => {
        //Cross-realm JSON records are still plain data. Canonicalize only their
        //top-level descriptors so the existing exact-field validator can check
        //them without evaluating getters or weakening its runtime-object checks.
        if(payload!==null&&typeof payload===`object`&&!Array.isArray(payload)){
            const prototype=Object.getPrototypeOf(payload);
            if(prototype!==null&&prototype!==Object.prototype&&Object.getPrototypeOf(prototype)===null)
                payload=Object.defineProperties(Object.create(null),Object.getOwnPropertyDescriptors(payload));
        }
        requireSnapshotFields(payload,[`format`,`version`,`root`,`nodes`]);
        if(payload.format!==`ReactionForge.ValueGraph`||payload.version!==1)
            throw new TypeError(`Invalid portable value graph.`);
        const nodes=graphDataArray(payload.nodes),values=new Array(nodes.length);
        const validateReference=reference=>{
            graphDataArray(reference);
            if(reference.length!==2)throw new TypeError(`Invalid value graph reference.`);
            if(reference[0]===`ref`){if(!Number.isSafeInteger(reference[1])||reference[1]<0||reference[1]>=nodes.length)throw new RangeError(`Value graph reference is outside the node table.`);}
            else if(reference[0]===`value`){
                graphAtom(reference[1],false);
            }else throw new TypeError(`Unknown value graph reference kind.`);
        };
        validateReference(payload.root);
        //Validate the complete record before wiring any graph edges.
        for(let index=0;index<nodes.length;index++){
            const node=graphDataArray(nodes[index]);
            if(node.length===2&&node[0]===`array`){
                for(const ref of graphDataArray(node[1]))validateReference(ref);
                values[index]=[];
            }else if(node.length===2&&node[0]===`atom`){
                values[index]=graphAtom(node[1],true);
            }else if(node.length===3&&node[0]===`record`&&typeof node[1]===`boolean`){
                const seen=new Set();
                for(const entry of graphDataArray(node[2])){
                    graphDataArray(entry);
                    if(entry.length!==2||typeof entry[0]!==`string`||seen.has(entry[0]))throw new TypeError(`Invalid or duplicate value graph field.`);
                    seen.add(entry[0]);validateReference(entry[1]);
                }
                values[index]=node[1]?Object.create(null):{};
            }else throw new TypeError(`Unknown or malformed value graph node.`);
        }
        const resolve=reference=>reference[0]===`ref`?values[reference[1]]:decodeSnapshotValue(reference[1]);
        for(let index=0;index<nodes.length;index++){
            const node=nodes[index],value=values[index];
            if(node[0]===`array`)for(const ref of node[1])value.push(resolve(ref));
            else if(node[0]===`record`)for(const[key,ref]of node[2])Object.defineProperty(value,key,{value:resolve(ref),enumerable:true,writable:true,configurable:true});
        }
        return resolve(payload.root);
    };

    let SnapshotCodec = class SnapshotCodec {
        static encodeGraph(value) { return encodeSnapshotGraph(value); }
        static decodeGraph(payload) { return decodeSnapshotGraph(payload); }
        static cloneGraph(value) { return cloneSnapshotGraph(value); }
        static captureValue(value) {
            encodeSnapshotValue(value);
            return ownSnapshotValue(value);
        }
        static encodeValue(value) {
            return encodeSnapshotValue(value);
        }
        static decodeValue(value) {
            return decodeSnapshotValue(value);
        }
        static encode(snapshot) {
            if (!(snapshot instanceof StateSnapshot))
                throw new TypeError(`Expected a captured StateSnapshot.`);

            const codecs = snapshotCodecs.get(snapshot);
            return snapshotRead(() => ({
                version: 1,
                records: snapshot.records.map(record => {
                    if (record.deleted)
                        return { id: record.id, revision: record.revision.toString(), deleted: true };

                    const fields = [];
                    for (const [id, value] of Object.entries(record.values)) {
                        const codec = codecs.get(record.id)?.get(id);
                        const encoded = codec === undefined ? value : operationResult(codec.encode(value));
                        fields.push([id, encodeSnapshotValue(encoded)]);
                    }

                    return { id: record.id, revision: record.revision.toString(), deleted: false, fields };
                })
            }));
        }
        static decode(payload, manager = null) {
            requireSnapshotFields(payload, [`version`, `records`]);
            if (payload.version !== 1 || manager !== null && !(manager instanceof SnapshotManager))
                throw new TypeError(`Unknown snapshot wire version or invalid manager.`);

            return snapshotRead(() => {
                const seen = new Set();
                return snapshotCollectionArray(payload.records).map(record => {
                    if (record?.deleted !== true && record?.deleted !== false)
                        throw new TypeError(`Snapshot records require an explicit deletion flag.`);

                    requireSnapshotFields(record, record.deleted ? [`id`, `revision`, `deleted`] : [`id`, `revision`, `deleted`, `fields`]);
                    const id = requireSnapshotId(record.id);
                    const revision = snapshotIntegerText(record.revision);
                    if (revision < 0n || seen.has(id))
                        throw new TypeError(`Duplicate snapshot group or invalid revision.`);

                    seen.add(id);
                    if (record.deleted)
                        return Object.freeze({ id, revision, deleted: true });

                    const group = manager?.getGroup(id);
                    if (manager !== null && group === undefined)
                        throw new Error(`Unknown snapshot group: ${id}`);

                    const values = Object.create(null);
                    for (const entry of snapshotCollectionArray(record.fields)) {
                        if (!Array.isArray(entry) || entry.length !== 2)
                            throw new TypeError(`Invalid snapshot field.`);

                        const key = requireSnapshotId(entry[0]);
                        if (Object.hasOwn(values, key))
                            throw new Error(`Duplicate snapshot field: ${key}`);

                        const helper = group?._helpers.get(key);
                        if (group !== undefined && helper === undefined)
                            throw new Error(`Unknown snapshot field: ${key}`);

                        const value = decodeSnapshotValue(entry[1]);
                        values[key] = helper?.codec ? operationResult(helper.codec.decode(value)) : value;
                    }

                    return { id, revision, deleted: false, values };
                });
            });
        }
        static stringify(snapshot) {
            return JSON.stringify(this.encode(snapshot));
        }
        static parse(text, manager = null) {
            if (typeof text !== `string`)
                throw new TypeError(`Snapshot JSON must be a string.`);

            return this.decode(JSON.parse(text), manager);
        }
    };


    //The facade owns no data. Each materialized record/list is an RF collection;
    //unvisited subtrees are immutable seeds, released when their collection opens.
    const documentViews = new WeakMap();
    const documentHole = Symbol(`documentHole`);
    const documentPath = path => {
        if (!Array.isArray(path) || path.some(key => typeof key !== `string` && !(Number.isInteger(key) && key >= 0)))
            throw new TypeError(`Document paths must be arrays of string keys or nonnegative integer indices.`);
        return [...path];
    };
    const documentIndex = key => typeof key === `string` && /^(0|[1-9][0-9]*)$/.test(key) && Number(key) < 0xffffffff ? Number(key) : null;
    const documentCopy = (value, ancestors = new Set()) => {
        const node = value !== null && typeof value === `object` ? documentViews.get(value) : undefined;
        if (node !== undefined)
            return node.snapshot();
        if (value === null || value === undefined || typeof value === `string` || typeof value === `boolean` || typeof value === `bigint`)
            return value;
        if (typeof value === `number` && Number.isFinite(value))
            return value;
        if (isLibraryValue(value))
            return value.clone;
        if (typeof value !== `object` || ancestors.has(value))
            throw new TypeError(`ReactiveDocument requires acyclic portable data; functions, symbols and nonfinite numbers are not supported.`);
        const array = Array.isArray(value);
        const prototype = Object.getPrototypeOf(value);
        if (!array && prototype !== null && Object.getPrototypeOf(prototype) !== null)
            throw new TypeError(`ReactiveDocument requires plain records, arrays or RF value types.`);
        const result = array ? new Array(value.length) : Object.create(prototype === null ? null : Object.prototype);
        ancestors.add(value);
        try {
            for (const key of Reflect.ownKeys(value)) {
                if (array && key === `length`) continue;
                const descriptor = Object.getOwnPropertyDescriptor(value, key);
                if (typeof key !== `string` || !descriptor.enumerable || !Object.hasOwn(descriptor, `value`) || array && documentIndex(key) === null)
                    throw new TypeError(`ReactiveDocument requires enumerable string data fields and indexed array elements.`);
                Object.defineProperty(result, key, { value: documentCopy(descriptor.value, ancestors), writable: true, configurable: true, enumerable: true });
            }
        }
        finally { ancestors.delete(value); }
        return result;
    };
    const documentOwn = value => {
        const node = value !== null && typeof value === `object` ? documentViews.get(value) : undefined;
        return node === undefined ? freezeOwnedValue(documentCopy(value)) : node.snapshot(true);
    };
    const documentEqual = (a, b) => {
        if (Object.is(a, b)) return true;
        if (isLibraryValue(a) || isLibraryValue(b)) return equalOwnedValues(a, b);
        if (a === null || b === null || typeof a !== `object` || typeof b !== `object` || Array.isArray(a) !== Array.isArray(b)) return false;
        const aKeys = Reflect.ownKeys(a), bKeys = Reflect.ownKeys(b);
        return aKeys.length === bKeys.length && aKeys.every((key, i) => key === bKeys[i] && documentEqual(a[key], b[key]));
    };
    const documentSlotType = createVariableType(`documentSlot`, value => {
        if (value === documentHole || value instanceof DocumentNode || value instanceof DocumentBinding ||
            value === null || value === undefined || [`string`, `boolean`, `bigint`].includes(typeof value) ||
            typeof value === `number` && Number.isFinite(value) || isLibraryValue(value)) return value;
        throw new TypeError(`Document collections contain owned nodes or portable atomic values.`);
    });

    //A path identity retains no values or reactive calculation. Its subscribed
    //prefix lives only while callbacks exist, and survives parent replacement.
    class DocumentMutationSource {
        constructor(document, path) {
            Object.defineProperties(this, {
                document: { value: document },
                path: { value: Object.freeze(documentPath(path)) }
            });
            this.indexNode = null;
        }
        attach() {
            this.document._assertLive();
            if (this.indexNode !== null) return;
            let node = this.document._mutationPaths ??= { children: new Map(), sources: new Set(), parent: null };
            for (const key of this.path.map(String)) {
                if (!node.children.has(key)) node.children.set(key, { children: new Map(), sources: new Set(), parent: node, key });
                node = node.children.get(key);
            }
            node.sources.add(this);
            this.indexNode = node;
            this.sequence = this.document._nextMutationSource++;
        }
        detach() {
            let node = this.indexNode;
            if (node === null) return;
            node.sources.delete(this);
            this.indexNode = null;
            while (!node.sources.size && !node.children.size) {
                if (node.parent === null) { this.document._mutationPaths = null; break; }
                node.parent.children.delete(node.key);
                node = node.parent;
            }
        }
    }

    //These are ordinary collection read signals, including presence of sparse
    //indices. They cache query results, never a second copy of document data.
    class DocumentList extends ReactiveList {
        constructor(name, values) {
            super(name, values, { type: documentSlotType });
            this._presenceReads = new Map();
            this._documentKeysReads = new Map();
        }
        hasIndex(index) { return this._observe(this._presenceReads, index, index < this._items.length && this._items[index] !== documentHole); }
        documentKeys() {
            const keys = [];
            for (let i = 0; i < this._items.length; i++) if (this._items[i] !== documentHole) keys.push(String(i));
            this._observe(this._documentKeysReads, null, keys.join(`,`));
            return keys;
        }
        _updateReads(change) {
            super._updateReads(change);
            if (this._presenceReads === undefined) return;
            for (const [index, signal] of this._presenceReads)
                signal.update(index < this._items.length && this._items[index] !== documentHole);
            if (this._documentKeysReads.size) {
                const keys = [];
                for (let i = 0; i < this._items.length; i++) if (this._items[i] !== documentHole) keys.push(String(i));
                this._documentKeysReads.get(null)?.update(keys.join(`,`));
            }
        }
    }

    class DocumentBinding {
        constructor(document, parent, key, options) {
            this.document = document;
            this.parent = parent;
            this.key = key;
            this.get = options.get;
            this.set = options.set;
            this.has = options.has ?? (() => true);
            this.remove = options.remove ?? null;
            this.sources = [...new Set((options.sources ?? []).map(snapshotRevisionSource))];
            this.mutationSources = [...new Set((options.sources ?? []).map(mutationSource))];
            this.mutationFilter = options.mutationFilter ?? null;
            this.mutationSelection = Object.hasOwn(options, `mutationKey`) ? { key: options.mutationKey } : null;
            this.mutationDisposers = [];
            this.mutationStateIdentity = {};
            this.mutationObserved = null;
            this.nativeChanged = detail => {
                if (document.isDisposed || !this.active()) return;
                if (this.mutationFilter !== null && !readOperationCalculation(() => this.mutationFilter(detail), VariableType.BOOLEAN)) return;
                const before = this.mutationObserved;
                const next = this.capture();
                const update = value => {
                    this.mutationObserved = value;
                    if (!deferStateOccurrenceOnce(this.changed)) this.changed();
                };
                if (before === null || next.exists === before.exists && documentEqual(next.value, before.value)) return;
                changeState(this.mutationStateIdentity, { apply: () => update(next), revert: () => update(before), detail: { operation: `documentMutationBaseline` } });
                const path = this.path();
                //A facade write reports its complete semantic operation once,
                //after its native setter returns. Other native writes report here.
                if (document._facadeMutationPaths.some(parent => parent !== null && parent.length <= path.length && parent.every((key, i) => key === path[i]))) return;
                document._emitMutation({ op: next.exists ? `set` : `delete`, path, exists: next.exists,
                    value: next.value, beforeExists: before.exists, beforeValue: before.value });
            };
            this.attached = false;
            this.observed = null;
            this.changed = () => {
                if (document.isDisposed || !this.active()) return;
                const next = this.capture();
                this.mutationObserved = next;
                if (this.observed !== null && (next.exists !== this.observed.exists || !documentEqual(next.value, this.observed.value))) {
                    const before = this.observed;
                    this.observed = next;
                    document._touch();
                    document._deliver({ op: next.exists ? `set` : `delete`, path: this.path(), value: next.value, beforeExists: before.exists, beforeValue: before.value });
                }
                else this.observed = next;
            };
        }
        location() { return this.parent.array ? this.parent.collection().indexOf(this) : this.key; }
        path() { const parent = this.parent.path(), key = this.location(); return parent === null || key === -1 ? null : [...parent, key]; }
        active() { const key = this.location(); return key !== -1 && this.path() !== null && this.parent.peek(key) === this; }
        get isBound() { return this.document._bindings.has(this); }
        dispose() { return this.document.isDisposed ? false : this.document.unbind(this); }
        capture() {
            const exists = operationResult(this.has());
            if (typeof exists !== `boolean`) throw new TypeError(`Document binding has() must return a boolean.`);
            return { exists, value: exists ? documentOwn(operationResult(this.get())) : undefined };
        }
        attach() {
            if (this.attached || this.document.isDisposed || !this.active()) return;
            this.observed = this.capture();
            this.attachMutationHooks();
            this.attached = true;
            for (const source of this.sources) {
                this.document._forwardSource(source, 1);
            }
        }
        detach() {
            this.detachMutationHooks();
            if (!this.attached) return;
            for (const source of this.sources) this.document._forwardSource(source, -1);
            this.attached = false;
        }
        attachMutationHooks() {
            if (this.mutationDisposers.length || this.document.isDisposed || !this.active()) return;
            this.mutationObserved = this.capture();
            for (const source of this.mutationSources) {
                const selection = source instanceof ReactiveMap || source instanceof ReactiveSet ? this.mutationSelection : null;
                this.mutationDisposers.push(addStateMutationCallback(source, this.nativeChanged, true, selection));
            }
        }
        detachMutationHooks() {
            for (const dispose of this.mutationDisposers) dispose();
            this.mutationDisposers.length = 0;
        }
    }

    class DocumentNode {
        constructor(document, seed, parent = null, key = null) {
            this.document = document;
            this.array = Array.isArray(seed);
            this.nullPrototype = !this.array && Object.getPrototypeOf(seed) === null;
            this.parent = parent;
            this.key = key;
            this.seed = seed;
            this.store = null;
            this.view = null;
            this.methods = new Map();
            this._boundDescendants = null;
        }
        collection() {
            if (this.store !== null) return this.store;
            const name = `${this.document.name}.node${this.document._nextNode++}`;
            if (this.array) {
                const values = Array.from({ length: this.seed.length }, (_, i) => Object.hasOwn(this.seed, i) ? this.wrap(this.seed[i], i) : documentHole);
                this.store = new DocumentList(name, values);
            }
            else this.store = new ReactiveMap(name, Object.keys(this.seed).map(key => [key, this.wrap(this.seed[key], key)]), { keyType: VariableType.STRING, valueType: documentSlotType });
            this.store._revision._snapshotChangeSource = this.document._revision;
            this.seed = null;
            return this.store;
        }
        wrap(value, key) { return value !== null && typeof value === `object` && !isLibraryValue(value) ? new DocumentNode(this.document, value, this, key) : value; }
        expose(value) { return value === documentHole ? undefined : value instanceof DocumentNode ? value.facade() : value instanceof DocumentBinding ? operationResult(value.get()) : value; }
        peek(key) { const store = this.collection(); return this.array ? store._items[key] : store._items.get(String(key)); }
        raw(key) { const store = this.collection(); return this.array ? store.at(Number(key)) : store.get(String(key)); }
        has(key) {
            const store = this.collection();
            const exists = this.array ? store.hasIndex(Number(key)) : store.has(String(key));
            const slot = this.peek(key);
            return exists && (!(slot instanceof DocumentBinding) || operationResult(slot.has()));
        }
        capture(key) {
            const store = this.collection();
            const slot = this.peek(key);
            const exists = this.array ? key < store._items.length && slot !== documentHole : store._items.has(String(key));
            if (!exists) return { exists: false, value: undefined };
            if (slot instanceof DocumentBinding) return slot.capture();
            return { exists: true, value: slot instanceof DocumentNode ? slot.snapshot(true) : documentOwn(slot) };
        }
        path() {
            if (this.parent === null) return this.document._root.value === this ? [] : null;
            const path = this.parent.path();
            if (path === null) return null;
            if (this.parent.array) {
                const index = this.parent.collection().indexOf(this);
                return index < 0 ? null : [...path, index];
            }
            return this.parent.peek(this.key) === this ? [...path, this.key] : null;
        }
        keys() {
            const store = this.collection();
            const keys = this.array ? store.documentKeys() : [...store.keys()];
            return keys.filter(key => { const slot = this.peek(key); return !(slot instanceof DocumentBinding) || operationResult(slot.has()); });
        }
        snapshot(owned = false) {
            if (this.store === null && (currentCalculation === null || currentCalculation === snapshotCalculation)) return owned ? this.seed : documentCopy(this.seed);
            if (currentCalculation === null || currentCalculation === snapshotCalculation) {
                //An external capture needs detached values, not collection read
                //signals. Walk owned slots directly; bound values still come from
                //their live owner and every nested object is copied.
                const store = this.collection();
                const result = this.array ? new Array(store._items.length) : Object.create(this.nullPrototype ? null : Object.prototype);
                for (const [key, slot] of store._items.entries()) {
                    if (slot === documentHole || slot instanceof DocumentBinding && !operationResult(slot.has())) continue;
                    const value = slot instanceof DocumentNode ? slot.snapshot(owned) :
                        slot instanceof DocumentBinding ? (owned ? documentOwn : documentCopy)(operationResult(slot.get())) :
                        isLibraryValue(slot) && !owned ? slot.clone : slot;
                    Object.defineProperty(result, key, { value, enumerable: true, configurable: true, writable: true });
                }
                return owned ? Object.freeze(result) : result;
            }
            const result = this.array ? new Array(this.collection().length) : Object.create(this.nullPrototype ? null : Object.prototype);
            for (const key of this.keys()) Object.defineProperty(result, key, { value: documentCopy(this.expose(this.raw(key))), enumerable: true, configurable: true, writable: true });
            return owned ? freezeOwnedValue(result) : result;
        }
        write(key, value) {
            const store = this.collection();
            const previous = this.peek(key);
            if (previous instanceof DocumentBinding) { operationResult(previous.set(documentCopy(value))); return; }
            if (previous instanceof DocumentNode && value !== null && typeof value === `object` && !isLibraryValue(value) && previous.array === Array.isArray(value)) {
                previous.replace(value);
                return;
            }
            const next = this.wrap(value, key);
            if (this.array) {
                while (store._items.length < key) store.push(documentHole);
                if (key === store._items.length) store.push(next); else store.set(key, next);
            }
            else store.set(String(key), next);
        }
        remove(key) {
            const previous = this.peek(key);
            if (previous instanceof DocumentBinding) {
                if (previous.remove === null) throw new Error(`Removing a bound field requires a binding remove() function.`);
                operationResult(previous.remove());
                return;
            }
            if (this.array) { if (key < this.collection()._items.length) this.collection().set(key, documentHole); }
            else this.collection().delete(String(key));
        }
        replace(seed) {
            //Unvisited equal subtrees have no bound setters or retained reads.
            //Keeping their owned seed avoids materializing a graph for a no-op.
            if (this.store === null && documentEqual(this.seed, seed)) return;
            const store = this.collection();
            const incoming = new Set(Object.keys(seed));
            for (const key of this.keys()) if (!incoming.has(key)) this.remove(this.array ? Number(key) : key);
            for (const key of Object.keys(seed)) this.write(this.array ? Number(key) : key, seed[key]);
            if (this.array && store._items.length > seed.length) store.splice(seed.length, store._items.length - seed.length);
            if (this.array) while (store._items.length < seed.length) store.push(documentHole);
        }
        set(key, value) {
            const path = this.path();
            const seed = documentOwn(value);
            return this.document._mutate(`set`, path === null ? null : [...path, key], seed, () => this.write(key, seed), this.peek(key));
        }
        delete(key) {
            const path = this.path();
            this.document._mutate(`delete`, path === null ? null : [...path, key], undefined, () => this.remove(key), this.peek(key));
            return true;
        }
        arrayMethod(name) {
            if (this.methods.has(name)) return this.methods.get(name);
            const store = this.collection();
            let method;
            if (name === `includes` || name === `indexOf` || name === `lastIndexOf`) {
                method = (value, from) => {
                    const node = documentViews.get(value);
                    const slot = node ?? value;
                    if (from === undefined && name === `includes`) return store.includes(slot) || value === undefined && store.includes(documentHole);
                    if (from === undefined && name === `indexOf`) return store.indexOf(slot);
                    return Array.prototype[name].call(this.facade(), value, from === undefined ? (name === `lastIndexOf` ? store.length - 1 : 0) : from);
                };
            }
            else if ([`push`, `pop`, `shift`, `unshift`, `splice`, `sort`, `reverse`, `fill`, `copyWithin`].includes(name)) {
                method = (...args) => {
                    const path = this.path();
                    let result;
                    this.document._mutate(name, path, undefined, () => {
                        // Preserve the owned list's structural deltas for ordinary
                        // editing. Copying/replacing the entire list here made one
                        // appended message invalidate every indexed projection.
                        if (name === `push` || name === `unshift`) {
                            const values = args.map(value => this.wrap(documentOwn(value), 0));
                            if (values.length) store.splice(name === `push` ? store.length : 0, 0, ...values);
                            result = store.length;
                            return;
                        }
                        if (name === `pop` || name === `shift`) {
                            result = store.length ? this.expose(store.splice(name === `pop` ? store.length - 1 : 0, 1)[0]) : undefined;
                            return;
                        }
                        if (name === `splice`) {
                            const integer = value => { const number = +value; return Number.isNaN(number) ? 0 : Math.trunc(number); };
                            const start = args.length ? integer(args[0]) : 0;
                            const index = start < 0 ? Math.max(store.length + start, 0) : Math.min(start, store.length);
                            const count = args.length < 2 ? (args.length ? store.length - index : 0) :
                                Math.min(Math.max(integer(args[1]), 0), store.length - index);
                            const values = args.slice(2).map(value => this.wrap(documentOwn(value), 0));
                            result = store.splice(index, count, ...values).map(slot => this.expose(slot));
                            return;
                        }
                        const slots = store.toArray();
                        if (name === `sort`) {
                            const compare = args[0];
                            if (compare !== undefined && typeof compare !== `function`) throw new TypeError(`Array comparator must be a function.`);
                            slots.sort((a, b) => {
                                if (a === documentHole || b === documentHole) return a === b ? 0 : a === documentHole ? 1 : -1;
                                const left = this.expose(a), right = this.expose(b);
                                if (left === undefined || right === undefined) return left === right ? 0 : left === undefined ? 1 : -1;
                                if (compare !== undefined) return compare(left, right);
                                const x = String(left), y = String(right);
                                return x < y ? -1 : x > y ? 1 : 0;
                            });
                            result = this.facade();
                        }
                        else if (name === `fill`) {
                            const marker = {};
                            Array.prototype.fill.apply(slots, [marker, ...args.slice(1)]);
                            for (let i = 0; i < slots.length; i++)
                                if (slots[i] === marker) slots[i] = this.wrap(documentOwn(args[0]), i);
                            result = this.facade();
                        }
                        else if (name === `copyWithin`) {
                            //Copy only the destinations. Unaffected records keep
                            //their identity and native bindings; copied records
                            //have independent ownership just like assigned data.
                            const indices = slots.map((_, index) => index);
                            Array.prototype.copyWithin.apply(indices, args);
                            for (let i = 0; i < slots.length; i++) {
                                if (indices[i] === i) continue;
                                const source = store._items[indices[i]];
                                slots[i] = source === documentHole ? documentHole : this.wrap(documentOwn(this.expose(source)), i);
                            }
                            result = this.facade();
                        }
                        else {
                            const supplied = name === `push` || name === `unshift` ? args.map(v => this.wrap(documentOwn(v), 0)) : name === `splice` ? [...args.slice(0, 2), ...args.slice(2).map(v => this.wrap(documentOwn(v), 0))] : args;
                            result = Array.prototype[name].apply(slots, supplied);
                            if (name === `reverse`) result = this.facade();
                            else if (name === `splice`) result = result.map(slot => this.expose(slot));
                            else if (name === `pop` || name === `shift`) result = this.expose(result);
                        }
                        store.replace(slots);
                    });
                    return result;
                };
            }
            else method = Array.prototype[name];
            this.methods.set(name, method);
            return method;
        }
        facade() {
            if (this.view !== null) return this.view;
            const target = this.array ? [] : Object.create(this.nullPrototype ? null : Object.prototype);
            const node = this;
            this.view = new Proxy(target, {
                get(_, key) {
                    node.document._assertLive();
                    if (node.array && key === `length`) return node.collection().length;
                    if (typeof key === `symbol`) return node.array && key === Symbol.iterator ? Array.prototype[Symbol.iterator] : Reflect.get(target, key);
                    const index = node.array ? documentIndex(key) : null;
                    if (!node.array || index !== null) {
                        //The value signal already tracks insertion/removal. Only
                        //undefined slots need a separate presence query to decide
                        //whether an own field shadows a prototype/fallback value.
                        const field = node.array ? index : key;
                        const slot = node.raw(field);
                        if (slot instanceof DocumentBinding ? operationResult(slot.has()) :
                            slot !== documentHole && (slot !== undefined || node.has(field))) return node.expose(slot);
                    }
                    if (key === `toJSON`) return () => node.snapshot();
                    if (node.array && typeof Array.prototype[key] === `function`) return node.arrayMethod(key);
                    return Reflect.get(target, key);
                },
                set(_, key, value) {
                    node.document._assertLive();
                    if (node.array && key === `length`) {
                        if (!Number.isInteger(value) || value < 0 || value > 0xffffffff) throw new RangeError(`Invalid array length.`);
                        node.document._mutate(`length`, node.path(), value, () => {
                            const store = node.collection();
                            if (value < store._items.length) store.splice(value, store._items.length - value);
                            while (value > store._items.length) store.push(documentHole);
                        });
                        return true;
                    }
                    const index = node.array ? documentIndex(key) : null;
                    if (typeof key !== `string` || node.array && index === null) throw new TypeError(`Document fields must be string keys or array indices.`);
                    node.set(node.array ? index : key, value);
                    return true;
                },
                deleteProperty(_, key) {
                    const index = node.array ? documentIndex(key) : null;
                    if (typeof key !== `string` || node.array && index === null) return false;
                    return node.delete(node.array ? index : key);
                },
                has(_, key) {
                    if (node.array && key === `length`) return true;
                    const index = node.array ? documentIndex(key) : null;
                    return typeof key === `string` && (!node.array || index !== null) && node.has(node.array ? index : key) || Reflect.has(target, key);
                },
                ownKeys() { return node.array ? [...node.keys(), `length`] : node.keys(); },
                getOwnPropertyDescriptor(_, key) {
                    if (node.array && key === `length`) return { value: node.collection().length, writable: true, enumerable: false, configurable: false };
                    const index = node.array ? documentIndex(key) : null;
                    if (typeof key !== `string` || node.array && index === null || !node.has(node.array ? index : key)) return undefined;
                    //Reflection tracks presence; reading the field itself tracks value.
                    const previous = currentCalculation;
                    currentCalculation = null;
                    try { return { value: node.expose(node.peek(node.array ? index : key)), writable: true, enumerable: true, configurable: true }; }
                    finally { currentCalculation = previous; }
                },
                defineProperty(_, key, descriptor) {
                    if (!Object.hasOwn(descriptor, `value`) || descriptor.configurable === false || descriptor.enumerable === false || descriptor.writable === false)
                        throw new TypeError(`Document fields must remain writable enumerable data properties.`);
                    if (node.array && key === `length`) return Reflect.set(node.view, key, descriptor.value);
                    const index = node.array ? documentIndex(key) : null;
                    if (typeof key !== `string` || node.array && index === null) throw new TypeError(`Invalid document field.`);
                    node.set(node.array ? index : key, descriptor.value);
                    return true;
                },
                setPrototypeOf() { throw new TypeError(`Document view prototypes are fixed.`); },
                preventExtensions() { throw new TypeError(`Document views cannot be frozen; freeze a detached snapshot instead.`); }
            });
            documentViews.set(this.view, this);
            return this.view;
        }
    }

    let ReactiveDocument = class ReactiveDocument {
        constructor(name, data, { beforeChange = null, afterChange = null, onChange = null, onMutation = null } = {}) {
            if (typeof name !== `string` || name === `` || /\s/.test(name)) throw new TypeError(`Document name must be a nonempty string without whitespace.`);
            if (beforeChange !== null) requireOperationFunction(beforeChange, `Document change guard`);
            if (afterChange !== null) requireOperationFunction(afterChange, `Document change consequence`);
            if (onChange !== null) requireOperationFunction(onChange, `Document change callback`);
            if (onMutation !== null) requireOperationFunction(onMutation, `Document mutation consequence`);
            this.name = name;
            this.beforeChange = beforeChange;
            this.afterChange = afterChange;
            this.onChange = onChange;
            this._onMutation = onMutation;
            this._facadeMutationPaths = [];
            this._mutationPaths = null;
            this._nextMutationSource = 0;
            this.isDisposed = false;
            this._nextNode = 0;
            this._bindings = new Set();
            this._bindingSync = bindings => this._syncBindings(bindings);
            this._forwardCounts = new Map();
            this._revision = new IntegerVariable(`${name}.revision`, 0);
            //A dirty signal is derived bookkeeping, not user state. In particular,
            //a bound source notifying after commit must not conflict with undo.
            this._revision._collectionRevision = true;
            this._revision._snapshotForwardSources = new Set();
            const seed = documentOwn(data);
            this._root = new Variable(`${name}.root`, this._wrapRoot(seed), { type: documentSlotType });
        }
        _assertLive() { if (this.isDisposed) throw new Error(`ReactiveDocument has been disposed.`); }
        get onMutation() { return this._onMutation; }
        set onMutation(callback) {
            this._assertLive();
            assertOperationMutation();
            assertOutsideStateTransaction(`Document mutation hook registration`);
            if (callback !== null) requireOperationFunction(callback, `Document mutation consequence`);
            this._onMutation = callback;
        }
        _wrapRoot(seed) { return seed !== null && typeof seed === `object` && !isLibraryValue(seed) ? new DocumentNode(this, seed) : seed; }
        get value() { this._assertLive(); const root = this._root.value; return root instanceof DocumentNode ? root.facade() : root; }
        at(path) {
            let value = this.value;
            for (const key of documentPath(path)) { if (value === null || value === undefined) return undefined; value = value[key]; }
            return value;
        }
        snapshot(path = []) { return documentCopy(this.at(path)); }
        static isView(value) { return value !== null && typeof value === `object` && documentViews.has(value); }
        static snapshot(value) { return documentCopy(value); }
        static projectBefore(current, changes, project) { return projectDocumentBefore(current, changes, project); }
        projectBefore(changes, project) { return projectDocumentBefore(this.value, changes, project); }
        pathOf(value) { const node = documentViews.get(value); return node?.document === this ? node.path() : null; }
        source(path = []) { const node = documentViews.get(this.at(path)); return node?.collection() ?? (path.length === 0 ? this._root : null); }
        collectionView(name, path = [], options = {}) { return new DocumentCollectionView(name, this, path, options); }
        mutationSource(path = []) { this._assertLive(); return new DocumentMutationSource(this, path); }
        _pathMutationSources(path) {
            const result = [];
            let node = this._mutationPaths;
            if (node === null) return result;
            for (const source of node.sources) result.push(source);
            for (const key of path) {
                node = node.children.get(String(key));
                if (node === undefined) return result;
                for (const source of node.sources) result.push(source);
            }
            const descendants = [...node.children.values()];
            while (descendants.length) {
                const child = descendants.pop();
                for (const source of child.sources) result.push(source);
                for (const next of child.children.values()) descendants.push(next);
            }
            if (result.length > 1) result.sort((a, b) => a.sequence - b.sequence);
            return result;
        }
        _routeMutation(change, replay = false) {
            for (const source of this._pathMutationSources(change.path)) {
                const detail = Object.freeze({ ...change, kind: `document`, source, document: this });
                if (replay) queueStateMutationReplay(source, detail); else dispatchStateMutation(source, detail);
            }
        }
        _capture(path) {
            if (path === null) return { exists: false, value: undefined };
            if (path.length === 0) return { exists: true, value: documentOwn(this.value) };
            const parent = this.at(path.slice(0, -1));
            const node = documentViews.get(parent);
            //Capture membership and value together. Reflection on the facade
            //would invoke a native getter just to check membership, then traverse
            //the same path again to obtain its value.
            if (node !== undefined) {
                const captured = node.capture(path.at(-1));
                if (node.array) captured.parentLength = node.collection().length;
                return captured;
            }
            const exists = parent !== null && typeof parent === `object` && Object.hasOwn(parent, path.at(-1));
            return { exists, value: exists ? documentOwn(parent[path.at(-1)]) : undefined };
        }
        _touch() { this._revision.value = this._revision._value === Number.MAX_SAFE_INTEGER ? 0 : this._revision._value + 1; }
        _deliver(change) {
            if (this.isDisposed || change.path === null || this.onChange === null) return;
            const owned = Object.freeze({ ...change, path: Object.freeze([...change.path]) });
            const notify = () => { if (!this.isDisposed) operationResult(this.onChange(owned)); };
            if (!deferStateOccurrence(notify)) notify();
        }
        _emitMutation(change) {
            if (this.isDisposed || change.path === null) return;
            if (this._facadeMutationPaths.some(parent => parent !== null && parent.length <= change.path.length && parent.every((key, i) => key === change.path[i]))) return;
            const owned = Object.freeze({ ...change, path: Object.freeze([...change.path]) });
            this._routeMutation(owned);
            if (this.onMutation !== null && !consequencesSuppressed()) operationResult(this.onMutation(owned));
        }
        _mutate(op, path, value, apply, binding = null) {
            this._assertLive();
            assertOperationMutation();
            return transaction(() => {
                const { exists: beforeExists, value: beforeValue, parentLength: beforeParentLength } = this._capture(path);
                const change = Object.freeze({ op, path: path === null ? null : Object.freeze([...path]), value, beforeExists, beforeValue,
                    ...(beforeParentLength === undefined ? {} : { beforeParentLength }) });
                const changesAttachments = binding instanceof DocumentNode ||
                    [`replace`, `pop`, `shift`, `splice`, `fill`, `copyWithin`, `length`].includes(op);
                const affectedNode = changesAttachments ? binding instanceof DocumentNode ? binding : documentViews.get(this.at(path ?? [])) : null;
                const affectedBindings = affectedNode?._boundDescendants ? new Set(affectedNode._boundDescendants) : null;
                let result;
                this._facadeMutationPaths.push(path);
                try {
                    if (path !== null && this.beforeChange !== null) operationResult(this.beforeChange(change));
                    result = apply();
                }
                finally { this._facadeMutationPaths.pop(); }
                if (path !== null && (this._mutationPaths !== null || this.onMutation !== null && !consequencesSuppressed())) {
                    const afterMutation = this._capture(path);
                    if (afterMutation.exists !== beforeExists || !documentEqual(beforeValue, afterMutation.value))
                        this._emitMutation({ ...change, exists: afterMutation.exists, value: afterMutation.value,
                            ...(afterMutation.parentLength === undefined ? {} : { parentLength: afterMutation.parentLength }) });
                }
                //Synchronous consequences share this mutation's rollback boundary.
                //They can admit newly inserted native owners before the caller
                //continues; committed observers receive their final resulting data.
                if (path !== null && this.afterChange !== null) operationResult(this.afterChange(change));
                if (path !== null) {
                    //Consequences may replace or relocate an ancestor. Resolve
                    //the original operation path again after they finish.
                    const { exists, value: after } = this._capture(path);
                    if (exists !== beforeExists || !documentEqual(beforeValue, after)) {
                        this._touch();
                        const emitted = { ...change, exists, value: after };
                        const deliver = event => {
                            this._deliver(event);
                            if (replayingStateChange) this._routeMutation(event, true);
                            if (affectedBindings !== null) this._scheduleBindingSync(affectedBindings);
                        };
                        //Sources publish bound writes after commit and coalesce writes
                        //made directly through the native owner in the same batch.
                        //A consequence can replace or remove the original binding.
                        if (!(binding instanceof DocumentBinding && binding.attached && binding.sources.length && this._bindings.has(binding) && binding.active())) {
                            deliver(emitted);
                            recordStateChange(this, () => deliver({ op: beforeExists ? `set` : `delete`, path, exists: beforeExists, value: beforeValue, beforeExists: exists, beforeValue: after }), () => deliver(emitted), { kind: `documentChange`, source: this, path });
                        }
                    }
                }
                return result;
            }, { record: false }).result;
        }
        replace(data) {
            const seed = documentOwn(data);
            this._mutate(`replace`, [], seed, () => {
                const root = this._root.value;
                if (root instanceof DocumentNode && seed !== null && typeof seed === `object` && !isLibraryValue(seed) && root.array === Array.isArray(seed)) root.replace(seed);
                else this._root.value = this._wrapRoot(seed);
            });
            return this.value;
        }
        bind(path, options) {
            this._assertLive();
            path = documentPath(path);
            if (path.length === 0) throw new TypeError(`Bind a document field, not its root.`);
            if (typeof options?.get !== `function` || typeof options?.set !== `function` || options.has !== undefined && typeof options.has !== `function` || options.remove !== undefined && typeof options.remove !== `function` || options.sources !== undefined && !Array.isArray(options.sources))
                throw new TypeError(`Document bindings require get/set functions and optional has/remove/sources.`);
            if (options.adopt !== undefined && typeof options.adopt !== `boolean`) throw new TypeError(`Document bind adopt option must be boolean.`);
            if (options.mutationFilter !== undefined) requireOperationFunction(options.mutationFilter, `Document binding mutation filter`);
            const parent = documentViews.get(this.at(path.slice(0, -1)));
            if (parent === undefined) throw new Error(`Document binding parent must be a record or array.`);
            const key = parent.array ? Number(path.at(-1)) : String(path.at(-1));
            if (parent.array && (!Number.isInteger(key) || key < 0 || key >= parent.collection().length)) throw new Error(`Binding array index must exist.`);
            const binding = new DocumentBinding(this, parent, key, options);
            const { exists, value: before } = parent.capture(key);
            transaction(() => {
                const previous = parent.peek(key);
                if (previous instanceof DocumentBinding) this.unbind(previous);
                if (exists && options.adopt !== false) operationResult(binding.set(documentCopy(before)));
                if (parent.array) parent.collection().set(key, binding); else parent.collection().set(key, binding);
                this._touch();
                this._addBinding(binding);
                recordStateChange(binding, () => {
                    this._removeBinding(binding);
                    binding.detachMutationHooks();
                    deferStateOccurrence(() => binding.detach());
                }, () => {
                    this._addBinding(binding);
                    binding.attachMutationHooks();
                    deferStateOccurrence(() => binding.attach());
                }, { kind: `documentBinding`, source: this, path });
                binding.attachMutationHooks();
                deferStateOccurrence(() => binding.attach());
            }, { record: false });
            return binding;
        }
        unbind(pathOrBinding, { preserve = true } = {}) {
            this._assertLive();
            if (typeof preserve !== `boolean`) throw new TypeError(`Document unbind preserve option must be boolean.`);
            let binding = pathOrBinding;
            if (!(binding instanceof DocumentBinding)) {
                const path = documentPath(pathOrBinding);
                if (!path.length) return false;
                const parent = documentViews.get(this.at(path.slice(0, -1)));
                binding = parent?.peek(parent.array ? Number(path.at(-1)) : String(path.at(-1)));
            }
            if (!(binding instanceof DocumentBinding)) return false;
            if (binding.document !== this) throw new TypeError(`Binding belongs to another document.`);
            if (!this._bindings.has(binding)) return false;
            const path = binding.path();
            const key = binding.location();
            const owned = preserve ? binding.capture() : { exists: false, value: undefined };
            this._mutate(`unbind`, path, owned.value, () => {
                if (key !== -1 && binding.parent.peek(key) === binding) {
                    const store = binding.parent.collection();
                    if (owned.exists) store.set(key, binding.parent.wrap(owned.value, key));
                    else if (binding.parent.array) store.set(key, documentHole);
                    else store.delete(key);
                }
                this._removeBinding(binding);
                binding.detachMutationHooks();
                recordStateChange(binding, () => {
                    this._addBinding(binding);
                    binding.attachMutationHooks();
                    deferStateOccurrence(() => binding.attach());
                }, () => {
                    this._removeBinding(binding);
                    binding.detachMutationHooks();
                    deferStateOccurrence(() => binding.detach());
                }, { kind: `documentUnbinding`, source: this, path });
                deferStateOccurrence(() => binding.detach());
            });
            return true;
        }
        _addBinding(binding) {
            if (this._bindings.has(binding)) return;
            this._bindings.add(binding);
            for (let node = binding.parent; node !== null; node = node.parent)
                (node._boundDescendants ??= new Set()).add(binding);
        }
        _removeBinding(binding) {
            if (!this._bindings.delete(binding)) return;
            for (let node = binding.parent; node !== null; node = node.parent) {
                node._boundDescendants?.delete(binding);
                if (node._boundDescendants?.size === 0) node._boundDescendants = null;
            }
        }
        _syncBindings(bindings = this._bindings) {
            if (this.isDisposed) return;
            for (const binding of bindings) {
                if (!this._bindings.has(binding)) continue;
                if (binding.active()) binding.attach(); else binding.detach();
            }
        }
        _scheduleBindingSync(bindings) {
            if (!bindings.size || this.isDisposed) return;
            if (!deferStateOccurrenceBatch(this._bindingSync, bindings)) this._syncBindings(bindings);
        }
        _forwardSource(source, delta) {
            const count = this._forwardCounts.get(source) ?? 0;
            const next = count + delta;
            if (next === 0) this._forwardCounts.delete(source); else this._forwardCounts.set(source, next);
            if (count !== 0 && next !== 0) return;
            const groups = snapshotBindings.get(this._revision);
            if (groups !== undefined) for (const [group, registrations] of groups) for (let i = 0; i < registrations; i++) {
                if (next === 0) removeSnapshotBinding(source, group); else addSnapshotBinding(source, group);
            }
            if (next === 0) this._revision._snapshotForwardSources.delete(source); else this._revision._snapshotForwardSources.add(source);
        }
        get snapshotSources() { return [this._revision]; }
        createSnapshotHelper(id) {
            this._assertLive();
            return new SnapshotHelper(id, { get: () => this.snapshot(), prepare: documentCopy, set: value => this.replace(value), reversible: true });
        }
        dispose() {
            assertOutsideStateTransaction(`Document disposal`);
            if (this.isDisposed) return;
            for (const binding of this._bindings) binding.detach();
            this._bindings.clear();
            this._mutationPaths = null;
            this.isDisposed = true;
            this.beforeChange = null;
            this.afterChange = null;
            this.onChange = null;
            this._onMutation = null;
        }
    };


    // A document view indexes its owned collection directly. Public rows remain
    // the same live facades used by application code; there is no mirrored array.
    // Key fields are observed independently from filter/sort fields, so a rename,
    // replacement or batched key swap updates lookup identity at the next read.
    class DocumentCollectionViewRowError extends TypeError {}
    let DocumentCollectionView = class DocumentCollectionView extends ReactiveCollectionView {
        constructor(name, document, path = [], { key = `id`, ...options } = {}) {
            if (!(document instanceof ReactiveDocument) || typeof key !== `string` || key === ``)
                throw new TypeError(`Document collection views require a document and a key field.`);
            const selectedPath = documentPath(path);
            const source = document.source(selectedPath);
            if (!(source instanceof ReactiveList || source instanceof ReactiveMap))
                throw new TypeError(`Document collection views require an array or record path.`);
            super(name, source, { ...options, key: item => {
                const node = documentViews.get(item);
                if (node === undefined || node.array)
                    throw new DocumentCollectionViewRowError(`Document collection view rows must be records.`);
                const slot = node.peek(key);
                if (slot instanceof DocumentBinding)
                    throw new TypeError(`Document collection keys cannot be native field bindings.`);
                return collectionViewId(node.expose(slot));
            } });
            this.document = document;
            this.path = Object.freeze(selectedPath);
            this.keyField = key;
        }
        _addRow(item, sourceKey, order) {
            return super._addRow(item instanceof DocumentNode ? item.facade() : item, sourceKey, order);
        }
        _project(row) {
            const id = collectionViewId(row.item[this.keyField]);
            return Object.freeze({ ...super._project(row), id });
        }
        _applyProjection(row) {
            const next = row.projection[readDependentValue]();
            const renamed = !Object.is(row.id, next.id);
            if (renamed) {
                const existing = this._rowsById.get(next.id);
                if (existing !== undefined && existing !== row)
                    throw new DuplicateCollectionViewIdError(next.id);
                this._rowsById.delete(row.id);
                row.id = next.id;
                this._rowsById.set(row.id, row);
            }
            return super._applyProjection(row) || renamed;
        }
        _reconcile() {
            const source = this.document.source(this.path);
            if (!(source instanceof ReactiveList || source instanceof ReactiveMap))
                throw new TypeError(`Document collection view path must remain an array or record.`);
            if (source !== this.source) {
                this._releaseIndex();
                this._source = source;
                this._isList = source instanceof ReactiveList;
                this._isMap = source instanceof ReactiveMap;
            }
            try { return super._reconcile(); }
            catch (error) {
                // A simultaneous swap can collide with a not-yet-rekeyed row. The
                // failed pass cleared its partial index; rebuilding validates the
                // final owned collection, still rejecting a real duplicate.
                if (!(error instanceof DuplicateCollectionViewIdError || error instanceof DocumentCollectionViewRowError)) throw error;
                return super._reconcile();
            }
        }
    };


    //A synchronous historical projection, not a second state store. Unchanged
    //branches are borrowed only during the pure callback; its result is detached.
    const projectDocumentBefore = (current, changes, project) => {
        requireOperationFunction(project, `Document projection`);
        if (!Array.isArray(changes)) throw new TypeError(`Document projection changes must be an ordered array.`);
        return readOperationCalculation(() => {
            const deleted = Symbol(`deletedProjectionField`);
            let active = true;
            const assertActive = () => { if (!active) throw new Error(`Document projection view has expired.`); };
            const views = new WeakMap(), borrowed = new WeakMap(), values = new WeakMap();
            class Node {
                constructor(base) {
                    if (base === null || typeof base !== `object` || isLibraryValue(base))
                        throw new TypeError(`Cannot project an inverse path through a non-container.`);
                    const prototype = Object.getPrototypeOf(base);
                    if (!Array.isArray(base) && prototype !== null && Object.getPrototypeOf(prototype) !== null)
                        throw new TypeError(`Document projections require portable records and arrays.`);
                    this.base = base;
                    this.array = Array.isArray(base);
                    this.prototype = prototype;
                    this.length = this.array ? base.length : null;
                    this.edits = new Map();
                }
                read(key) {
                    key = String(key);
                    if (this.array && key === `length`) return { exists: true, value: this.length };
                    const index = this.array ? documentIndex(key) : null;
                    if (index !== null && index >= this.length) return { exists: false, value: undefined };
                    if (this.edits.has(key)) {
                        const value = this.edits.get(key);
                        return { exists: value !== deleted, value: value === deleted ? undefined : value };
                    }
                    const descriptor = Object.getOwnPropertyDescriptor(this.base, key);
                    if (descriptor === undefined) return { exists: false, value: undefined };
                    if (!Object.hasOwn(descriptor, `value`) || !descriptor.enumerable)
                        throw new TypeError(`Document projections require enumerable data fields.`);
                    //Native views track value reads separately from reflection.
                    return { exists: true, value: documentViews.has(this.base) ? this.base[key] : descriptor.value };
                }
                write(key, value) {
                    key = String(key);
                    const index = this.array ? documentIndex(key) : null;
                    if (this.array && index === null) throw new TypeError(`Inverse array paths must address indexed elements.`);
                    this.edits.set(key, value);
                    if (index !== null && value !== deleted && index >= this.length) this.length = index + 1;
                }
                keys() {
                    const keys = Reflect.ownKeys(this.base).filter(key => key !== `length` || !this.array);
                    const included = new Set(keys);
                    for (const key of this.edits.keys()) if (!included.has(key)) { included.add(key); keys.push(key); }
                    const result = keys.filter(key => {
                        if (typeof key !== `string`) throw new TypeError(`Document projections require string data fields.`);
                        const index = this.array ? documentIndex(key) : null;
                        return this.edits.get(key) !== deleted && (!this.array || index !== null && index < this.length);
                    });
                    if (this.array) result.push(`length`);
                    return result;
                }
            }
            const node = value => value instanceof Node ? value : new Node(value);
            const view = value => {
                if (value === null || typeof value !== `object`) return value;
                if (isLibraryValue(value)) {
                    if (!values.has(value)) values.set(value, documentOwn(value));
                    return values.get(value);
                }
                if (!(value instanceof Node)) {
                    if (!borrowed.has(value)) borrowed.set(value, new Node(value));
                    value = borrowed.get(value);
                }
                if (views.has(value)) return views.get(value);
                const target = value.array ? [] : Object.create(value.prototype === null ? null : Object.prototype);
                const reject = () => { assertActive(); throw new Error(`Document projection views are read-only.`); };
                const proxy = new Proxy(target, {
                    get(_, key, receiver) {
                        assertActive();
                        if (typeof key === `symbol`) return Reflect.get(target, key, receiver);
                        const item = value.read(key);
                        return item.exists ? view(item.value) : Reflect.get(target, key, receiver);
                    },
                    has(_, key) { assertActive(); return typeof key === `string` && value.read(key).exists || Reflect.has(target, key); },
                    ownKeys() { assertActive(); return value.keys(); },
                    getOwnPropertyDescriptor(_, key) {
                        assertActive();
                        if (value.array && key === `length`) return { value: value.length, writable: true, enumerable: false, configurable: false };
                        if (typeof key !== `string`) return undefined;
                        const item = value.read(key);
                        return item.exists ? { value: view(item.value), writable: false, enumerable: true, configurable: true } : undefined;
                    },
                    getPrototypeOf() { assertActive(); return Object.getPrototypeOf(target); },
                    set: reject, deleteProperty: reject, defineProperty: reject, setPrototypeOf: reject, preventExtensions: reject
                });
                views.set(value, proxy);
                return proxy;
            };
            try {
                let root = current;
                for (let i = changes.length - 1; i >= 0; i--) {
                    const change = changes[i];
                    if (change === null || typeof change !== `object` || typeof change.beforeExists !== `boolean`)
                        throw new TypeError(`Document inverse changes require beforeExists and a path.`);
                    const path = documentPath(change.path);
                    if (!path.length) { root = change.beforeExists ? change.beforeValue : undefined; continue; }
                    root = node(root);
                    let parent = root;
                    for (const key of path.slice(0, -1)) {
                        const child = parent.read(key);
                        if (!child.exists) throw new Error(`Document inverse path has a missing parent.`);
                        const next = node(child.value);
                        parent.write(key, next);
                        parent = next;
                    }
                    parent.write(path.at(-1), change.beforeExists ? change.beforeValue : deleted);
                    if (change.beforeParentLength !== undefined) {
                        if (!parent.array || !Number.isInteger(change.beforeParentLength) || change.beforeParentLength < 0 || change.beforeParentLength > 0xffffffff)
                            throw new TypeError(`Document inverse parent length must describe an array.`);
                        parent.length = change.beforeParentLength;
                    }
                }
                return { value: documentOwn(operationResult(project(view(root)))) };
            }
            finally { active = false; }
        }, VariableType.RECORD).value;
    };


    //Only ready lane heads enter the pool. Two indexed heaps allow reserved
    //interactive capacity without scanning a large blocked bulk backlog.
    const requireWorkPriority = value => {
        if (!Number.isSafeInteger(value))
            throw new TypeError(`Work priority must be a safe integer.`);

        return value;
    };
    const requireWorkInteractive = value => {
        if (typeof value !== `boolean`)
            throw new TypeError(`Interactive work must be boolean.`);

        return value;
    };
    const workEntryBefore = (a, b) => a.priority > b.priority || a.priority === b.priority && a.order < b.order;

    let WorkReadyHeap = class WorkReadyHeap {
        constructor() {
            this._items = [];
        }
        get size() { return this._items.length; }
        get first() { return this._items[0]; }
        _swap(a, b) {
            const items = this._items;
            [items[a], items[b]] = [items[b], items[a]];
            items[a].index = a;
            items[b].index = b;
        }
        _up(index) {
            while (index > 0) {
                const parent = Math.floor((index - 1) / 2);
                if (!workEntryBefore(this._items[index], this._items[parent]))
                    break;

                this._swap(index, parent);
                index = parent;
            }

            return index;
        }
        _down(index) {
            const items = this._items;
            while (index * 2 + 1 < items.length) {
                let child = index * 2 + 1;
                if (child + 1 < items.length && workEntryBefore(items[child + 1], items[child]))
                    child++;

                if (!workEntryBefore(items[child], items[index]))
                    break;

                this._swap(index, child);
                index = child;
            }
        }
        add(entry) {
            entry.index = this._items.length;
            this._items.push(entry);
            this._up(entry.index);
        }
        remove(entry) {
            const index = entry.index;
            const last = this._items.pop();
            entry.index = -1;
            if (last === entry)
                return;

            this._items[index] = last;
            last.index = index;
            this._down(this._up(index));
        }
        changed(entry) {
            this._down(this._up(entry.index));
        }
    };

    let WorkPool = class WorkPool {
        constructor({ concurrency, reservedInteractive = 0 } = {}) {
            if (!Number.isSafeInteger(concurrency) || concurrency < 1 || !Number.isSafeInteger(reservedInteractive) ||
                reservedInteractive < 0 || reservedInteractive >= concurrency)
                throw new RangeError(`Work pool needs positive concurrency and fewer reserved slots than total slots.`);

            this._concurrency = concurrency;
            this._reservedInteractive = reservedInteractive;
            this._interactive = new WorkReadyHeap();
            this._bulk = new WorkReadyHeap();
            this._ready = new Map();
            this._running = new Map();
            this._bulkRunning = 0;
            this._nextOrder = 0n;
            this._scheduled = false;
            this._lastStatusObserverError = null;
            this._summary = new Variable(`WorkPool.summary`, this._summaryValue(), { type: VariableType.RECORD });
        }

        get concurrency() { return this._concurrency; }
        get reservedInteractive() { return this._reservedInteractive; }
        get summary() { return this._summary.value; }
        get pendingCount() { return this.summary.pendingCount; }
        get runningCount() { return this.summary.runningCount; }
        get lastStatusObserverError() { return this._lastStatusObserverError; }
        _summaryValue() {
            return Object.freeze({
                concurrency: this.concurrency,
                reservedInteractive: this.reservedInteractive,
                pendingCount: this._ready.size,
                runningCount: this._running.size,
                interactivePending: this._interactive.size,
                bulkPending: this._bulk.size,
                interactiveRunning: this._running.size - this._bulkRunning,
                bulkRunning: this._bulkRunning
            });
        }
        _publish() {
            publishOperationalStatus(this, () => { this._summary.value = this._summaryValue(); });
        }
        _heap(interactive) {
            return interactive ? this._interactive : this._bulk;
        }
        _admit(job, launch) {
            if (this._ready.has(job) || this._running.has(job))
                throw new Error(`Work is already admitted to this pool.`);

            const entry = {
                job, launch, priority: job.priority, interactive: job.interactive,
                order: ++this._nextOrder, index: -1
            };
            this._ready.set(job, entry);
            this._heap(entry.interactive).add(entry);
            this._schedule();
            this._publish();
        }
        _remove(job) {
            const entry = this._ready.get(job);
            if (entry === undefined)
                return false;

            this._ready.delete(job);
            this._heap(entry.interactive).remove(entry);
            this._schedule();
            this._publish();
            return true;
        }
        _reprioritize(job) {
            const entry = this._ready.get(job);
            if (entry === undefined)
                return;

            const interactive = job.interactive;
            const priority = job.priority;
            if (entry.interactive === interactive) {
                entry.priority = priority;
                this._heap(interactive).changed(entry);
            }
            else {
                this._heap(entry.interactive).remove(entry);
                entry.interactive = interactive;
                entry.priority = priority;
                this._heap(interactive).add(entry);
            }

            this._schedule();
            this._publish();
        }
        _next() {
            if (this._running.size >= this.concurrency)
                return undefined;

            const interactive = this._interactive.first;
            const bulk = this._bulkRunning < this.concurrency - this.reservedInteractive ? this._bulk.first : undefined;
            if (interactive === undefined)
                return bulk;

            return bulk === undefined || workEntryBefore(interactive, bulk) ? interactive : bulk;
        }
        _schedule() {
            if (this._scheduled || this._next() === undefined)
                return;

            this._scheduled = true;
            queueMicrotask(() => {
                //Keep this flag set during admission; callbacks can submit more
                //work. Never start more than the number of available slots.
                try {
                    while (true) {
                        const entry = this._next();
                        if (entry === undefined)
                            break;

                        this._ready.delete(entry.job);
                        this._heap(entry.interactive).remove(entry);
                        this._running.set(entry.job, entry);
                        if (!entry.interactive)
                            this._bulkRunning++;

                        this._publish();

                        //A slot is claimed before launch and released only when
                        //the real execution settles, not when cancel() rejects.
                        let execution;
                        try {
                            execution = entry.launch();
                        }
                        catch (error) {
                            execution = Promise.reject(error);
                        }

                        Promise.resolve(execution).then(() => this._release(entry), error => {
                            this._lastStatusObserverError = error;
                            this._release(entry);
                        });
                    }
                }
                finally {
                    this._scheduled = false;
                    this._schedule();
                }
            });
        }
        _settle(job) {
            const entry = this._running.get(job);
            if (entry !== undefined)
                this._release(entry);
        }
        _release(entry) {
            if (!this._running.delete(entry.job))
                return;

            if (!entry.interactive)
                this._bulkRunning--;

            this._schedule();
            this._publish();
        }
    };

    const workAbortError = reason => {
        if (reason instanceof Error && reason.name === `AbortError`)
            return reason;

        const error = new Error(typeof reason === `string` ? reason : `Work was cancelled.`);
        error.name = `AbortError`;
        return error;
    };

    let WorkJob = class WorkJob {
        constructor(manager, key, callback, label, kind, pool = null, priority = 0, interactive = false) {
            this.manager = manager;
            this.key = key;
            this.label = label;
            this.kind = kind;
            this._pool = pool;
            this._priority = new IntegerVariable(`Work.priority`, requireWorkPriority(priority));
            this._interactive = new BooleanVariable(`Work.interactive`, requireWorkInteractive(interactive));
            this._callback = callback;
            this._controller = new AbortController();
            this._state = new StringVariable(`Work.state`, `queued`);
            this._progress = new Variable(`Work.progress`, null, { type: VariableType.nullable(VariableType.NUMBER) });
            this._detail = new StringVariable(`Work.detail`, ``);
            this.state = new StringDependentVariable(`Work.status`, () => this.status);
            this.progress = new DependentVariable(`Work.fraction`, () => this.progressValue, { type: VariableType.nullable(VariableType.NUMBER) });
            this.detail = new StringDependentVariable(`Work.description`, () => this._detail.value);
            this.result = undefined;
            this.error = null;
            this.committed = false;
            this.commitReceipt = null;
            this._committing = false;
            this._cancelAfterCommit = null;
            this.promise = new Promise((resolve, reject) => {
                this._resolve = resolve;
                this._reject = reject;
            });
            //Consumers can await or handle the original rejecting promise without
            //an ignored cancellation producing an unhandled rejection.
            this.promise.catch(() => {});
        }
        get pool() { return this._pool; }
        get priority() { return this._priority.value; }
        get interactive() { return this._interactive.value; }
        setPriority = (priority, { interactive = this.interactive } = {}) => {
            assertOperationMutation();
            assertOutsideStateTransaction(`Work reprioritization`);
            requireWorkPriority(priority);
            requireWorkInteractive(interactive);
            if (this.status !== `queued`)
                return false;

            if (priority === this.priority && interactive === this.interactive)
                return false;

            batch(() => {
                this._priority.value = priority;
                this._interactive.value = interactive;
                this.pool?._reprioritize(this);
            });
            return true;
        };
        promote = (priority = this.priority, { interactive = this.interactive } = {}) => {
            requireWorkInteractive(interactive);
            return this.setPriority(Math.max(this.priority, requireWorkPriority(priority)), { interactive: this.interactive || interactive });
        };

        get status() { return this._state.value; }
        get progressValue() { return this._progress.value; }
        get signal() { return this._controller.signal; }
        get isCurrent() {
            return !this.signal.aborted && !this.manager.isDisposed && (this.kind === `ordered` || this.manager._background.get(this.key) === this) &&
                (this.status === `queued` || this.status === `running`);
        }
        throwIfCancelled() {
            if (!this.isCurrent)
                throw workAbortError(this.signal.reason);
        }
        reportProgress = (fraction, detail = ``) => {
            assertOperationMutation();
            if (!this.isCurrent)
                return false;

            if (fraction !== null && (!Number.isFinite(fraction) || fraction < 0 || fraction > 1) || typeof detail !== `string`)
                throw new RangeError(`Progress must be null or a fraction from zero to one, with text detail.`);

            batch(() => {
                this._progress.value = fraction;
                this._detail.value = detail;
            });
            return true;
        }
        commit = callback => {
            this.throwIfCancelled();
            requireOperationFunction(callback, `Work result application`);
            if (this._committing)
                throw new Error(`Cannot nest a work commit.`);

            this._committing = true;
            try {
                const result = operationResult(callback());
                this.committed = true;
                this.commitReceipt = result;
                if (result?.committed === true && result.observerError instanceof TransactionCommitError)
                    throw result.observerError;

                return result;
            }
            catch (error) {
                if (error instanceof TransactionCommitError) {
                    this.committed = true;
                    if (this.commitReceipt?.observerError !== error)
                        this.commitReceipt = error.receipt;
                }

                throw error;
            }
            finally {
                this._committing = false;
                if (this._cancelAfterCommit !== null) {
                    const reason = this._cancelAfterCommit;
                    this._cancelAfterCommit = null;
                    this.cancel(reason);
                }
            }
        }
        cancel = reason => {
            assertOperationMutation();
            assertOutsideStateTransaction(`Work cancellation`);
            if (this.status !== `queued` && this.status !== `running`)
                return false;

            if (this._committing) {
                this._cancelAfterCommit = workAbortError(reason);
                return true;
            }

            const queued = this.status === `queued`;
            this._controller.abort(workAbortError(reason));
            this.error = this.signal.reason;
            try {
                this._state.value = this.committed ? `committedWithError` : `cancelled`;
            }
            finally {
                this._reject(this.error);
                if (queued)
                    this.manager._removeQueued(this);
            }

            return true;
        }
    };

    let WorkManager = class WorkManager {
        constructor({ pool = null } = {}) {
            if (pool !== null && !(pool instanceof WorkPool))
                throw new TypeError(`WorkManager pool must be a WorkPool or null.`);

            this._pool = pool;
            this._lanes = new Map();
            this._background = new Map();
            this._jobs = new Set();
            this._disposed = false;
        }
        get pool() { return this._pool; }
        get size() { return this._jobs.size; }
        get isDisposed() { return this._disposed; }
        _assertLive() {
            assertOperationMutation();
            assertOutsideStateTransaction(`Asynchronous work`);
            if (this._disposed)
                throw new Error(`Work manager is disposed.`);
        }
        _create(key, callback, label, kind, pool, priority, interactive) {
            this._assertLive();
            requireSnapshotId(key);
            if (typeof callback !== `function` || typeof label !== `string`)
                throw new TypeError(`Work requires a callback and label.`);

            if (pool !== null && !(pool instanceof WorkPool))
                throw new TypeError(`Work pool must be a WorkPool or null.`);

            const job = new WorkJob(this, key, callback, label, kind, pool, priority, interactive);
            this._jobs.add(job);
            return job;
        }
        enqueue(key, callback, { label = key, pool = this.pool, priority = 0, interactive = false } = {}) {
            const job = this._create(key, callback, label, `ordered`, pool, priority, interactive);
            let lane = this._lanes.get(key);
            if (lane === undefined) {
                lane = { queue: new Set(), running: null, waiting: null };
                this._lanes.set(key, lane);
            }

            lane.queue.add(job);
            this._schedule(key, lane);
            return job;
        }
        start(key, callback, { label = key, replace = false, pool, priority, interactive = false } = {}) {
            this._assertLive();
            requireSnapshotId(key);
            if (priority !== undefined)
                requireWorkPriority(priority);

            requireWorkInteractive(interactive);
            const existing = this._background.get(key);
            if (existing?.isCurrent && !replace) {
                if (pool !== undefined && pool !== existing.pool)
                    throw new Error(`Cannot change the pool of an existing work request.`);

                existing.promote(priority ?? existing.priority, { interactive });
                return existing;
            }

            const job = this._create(key, callback, label, `background`, pool === undefined ? this.pool : pool, priority ?? 0, interactive);
            this._background.set(key, job);
            try {
                existing?.cancel(`Superseded by newer work.`);
            }
            catch (error) {
                job.cancel(error);
                throw error;
            }
            if (job.status === `queued` && job.isCurrent)
                this._admit(job);

            return job;
        }
        _admit(job, lane = null) {
            const launch = () => {
                if (job.status !== `queued` || lane !== null && lane.waiting !== job)
                    return;

                if (lane !== null) {
                    lane.waiting = null;
                    lane.queue.delete(job);
                    lane.running = job;
                }

                return this._run(job, lane);
            };
            if (job.pool === null) {
                queueMicrotask(launch);
            }
            else {
                job.pool._admit(job, launch);
            }
        }
        _schedule(key, lane) {
            if (lane.running !== null || lane.waiting !== null)
                return;

            if (lane.queue.size === 0) {
                if (this._lanes.get(key) === lane)
                    this._lanes.delete(key);

                return;
            }

            const job = lane.queue.values().next().value;
            lane.waiting = job;
            this._admit(job, lane);
        }
        _removeQueued(job) {
            this._jobs.delete(job);
            if (job.kind === `ordered`) {
                const lane = this._lanes.get(job.key);
                lane?.queue.delete(job);
                if (lane?.waiting === job)
                    lane.waiting = null;

                job.pool?._remove(job);
                if (lane !== undefined)
                    this._schedule(job.key, lane);
            }
            else {
                if (this._background.get(job.key) === job)
                    this._background.delete(job.key);

                job.pool?._remove(job);
            }
        }
        async _run(job, lane = null) {
            try {
                job.throwIfCancelled();
                job._state.value = `running`;
                job.throwIfCancelled();
                const result = await job._callback(job);
                job.throwIfCancelled();
                job.result = result;
                job._state.value = `completed`;
                job._resolve(result);
            }
            catch (error) {
                if (job.status !== `cancelled` && job.status !== `committedWithError`) {
                    if (error instanceof TransactionCommitError) {
                        job.committed = true;
                        if (job.commitReceipt?.observerError !== error)
                            job.commitReceipt = error.receipt;
                    }

                    job.error = error;
                    try {
                        job._state.value = job.committed ? `committedWithError` : error instanceof TransactionRollbackError ? `uncertain` : job.status === `completed` ? `completedWithError` : `failed`;
                    }
                    catch (notificationError) {
                        job.error = new AggregateError([error, notificationError], `Work and failure notification failed.`);
                    }
                    finally {
                        job._reject(job.error);
                    }
                }
            }
            finally {
                this._jobs.delete(job);
                job.pool?._settle(job);
                if (lane !== null) {
                    //A cancelled running job retains its lane until the underlying
                    //work actually settles, even if it ignores AbortSignal.
                    lane.running = null;
                    this._schedule(job.key, lane);
                }
                else if (this._background.get(job.key) === job) {
                    this._background.delete(job.key);
                }
            }
        }
        cancel(key, reason) {
            this._assertLive();
            let count = 0;
            for (const job of [...this._jobs]) {
                if (job.key === key && job.cancel(reason))
                    count++;
            }

            return count;
        }
        dispose = () => {
            if (this._disposed)
                return;

            assertOperationMutation();
            assertOutsideStateTransaction(`Work disposal`);
            this._disposed = true;
            const errors = [];
            for (const job of [...this._jobs]) {
                try {
                    job.cancel(`Work manager disposed.`);
                }
                catch (error) {
                    errors.push(error);
                }
            }

            throwActionErrors(errors, `Work manager disposal failed.`);
        };
    };

    const workerChannel = `ReactionForge.WorkerRPC.v1`;
    let nextWorkerClientIdentity = 0n;
    const requireWorkerEndpoint = endpoint => {
        if (typeof endpoint?.postMessage !== `function` || typeof endpoint.addEventListener !== `function` || typeof endpoint.removeEventListener !== `function`)
            throw new TypeError(`Expected a Worker or MessagePort-style endpoint.`);

        return endpoint;
    };
    const workerErrorRecord = error => ({ name: typeof error?.name === `string` ? error.name : `Error`, message: typeof error?.message === `string` ? error.message : String(error) });
    const fromWorkerError = record => {
        const error = new Error(record?.message ?? `Worker request failed.`);
        error.name = record?.name ?? `Error`;
        return error;
    };

    let WorkerTransfer = class WorkerTransfer {
        constructor(value, transfer) {
            if (!Array.isArray(transfer))
                throw new TypeError(`Worker transfer list must be an Array.`);

            this.value = value;
            this.transfer = transfer;
        }
    };

    let WorkerClient = class WorkerClient {
        constructor(endpoint, { terminateOnDispose = false, channel = workerChannel } = {}) {
            this._endpoint = requireWorkerEndpoint(endpoint);
            this._channel = requireSnapshotId(channel);
            this._terminate = terminateOnDispose;
            this._identity = ++nextWorkerClientIdentity;
            this._next = 0n;
            this._pending = new Map();
            this._disposed = false;
            endpoint.addEventListener(`message`, this._receive);
            endpoint.addEventListener(`messageerror`, this._failed);
            endpoint.addEventListener(`error`, this._failed);
            endpoint.start?.();
        }
        get size() { return this._pending.size; }
        get isDisposed() { return this._disposed; }
        call(method, payload, { signal = null, onProgress = null, transfer = [] } = {}) {
            assertOperationMutation();
            assertOutsideStateTransaction(`Worker request`);
            if (this._disposed)
                throw new Error(`Worker client is disposed.`);

            requireSnapshotId(method);
            if (onProgress !== null && typeof onProgress !== `function` || !Array.isArray(transfer))
                throw new TypeError(`Invalid worker call options.`);

            if (signal !== null && (typeof signal.addEventListener !== `function` || typeof signal.removeEventListener !== `function`))
                throw new TypeError(`Expected an AbortSignal.`);

            if (signal?.aborted)
                return Promise.reject(workAbortError(signal.reason));

            const id = `${this._identity}:${++this._next}`;
            return new Promise((resolve, reject) => {
                const abort = () => {
                    const pending = this._take(id);
                    if (pending === undefined)
                        return;

                    reject(workAbortError(signal.reason));
                    try {
                        this._post({ kind: `cancel`, id });
                    }
                    catch {
                        //Local cancellation has already settled the request.
                    }
                };
                this._pending.set(id, { resolve, reject, signal, abort, onProgress });
                signal?.addEventListener(`abort`, abort, { once: true });
                try {
                    this._post({ kind: `request`, id, method, payload }, transfer);
                }
                catch (error) {
                    this._take(id);
                    reject(error);
                }
            });
        }
        _post(message, transfer = []) {
            this._endpoint.postMessage({ channel: this._channel, ...message }, transfer);
        }
        _take(id) {
            const entry = this._pending.get(id);
            if (entry !== undefined) {
                this._pending.delete(id);
                entry.signal?.removeEventListener(`abort`, entry.abort);
            }

            return entry;
        }
        _receive = event => {
            const message = event.data;
            if (message?.channel !== this._channel || typeof message.id !== `string`)
                return;

            if (message.kind === `progress`) {
                const entry = this._pending.get(message.id);
                try {
                    entry?.onProgress?.(message.payload);
                }
                catch (error) {
                    this._take(message.id)?.reject(error);
                    try {
                        this._post({ kind: `cancel`, id: message.id });
                    }
                    catch {
                        //The progress callback's original error is authoritative.
                    }
                }

                return;
            }

            if (message.kind !== `result` && message.kind !== `error`)
                return;

            const entry = this._take(message.id);
            if (message.kind === `result`) {
                entry?.resolve(message.payload);
            }
            else {
                entry?.reject(fromWorkerError(message.error));
            }
        }
        _failed = event => {
            const error = event.error ?? new Error(event.message || `Worker transport failed.`);
            for (const id of this._pending.keys()) {
                this._take(id).reject(error);
            }
        }
        dispose = () => {
            assertOperationMutation();
            assertOutsideStateTransaction(`Worker disposal`);
            if (this._disposed)
                return;

            this._disposed = true;
            for (const id of this._pending.keys()) {
                this._take(id).reject(workAbortError(`Worker client disposed.`));
                try {
                    this._post({ kind: `cancel`, id });
                }
                catch {
                    //The endpoint may already be closed.
                }
            }

            this._endpoint.removeEventListener(`message`, this._receive);
            this._endpoint.removeEventListener(`messageerror`, this._failed);
            this._endpoint.removeEventListener(`error`, this._failed);
            if (this._terminate)
                this._endpoint.terminate?.();
        };
    };

    let WorkerServer = class WorkerServer {
        constructor(endpoint, handlers, { channel = workerChannel } = {}) {
            this._endpoint = requireWorkerEndpoint(endpoint);
            this._channel = requireSnapshotId(channel);
            this._handlers = new Map(Object.entries(handlers));
            if ([...this._handlers.values()].some(handler => typeof handler !== `function`))
                throw new TypeError(`Worker handlers must be functions.`);

            this._running = new Map();
            this._disposed = false;
            endpoint.addEventListener(`message`, this._receive);
            endpoint.start?.();
        }
        _post(message, transfer = []) {
            this._endpoint.postMessage({ channel: this._channel, ...message }, transfer);
        }
        _receive = event => {
            const message = event.data;
            if (this._disposed || message?.channel !== this._channel || typeof message.id !== `string`)
                return;

            if (message.kind === `cancel`) {
                this._running.get(message.id)?.abort(workAbortError());
                return;
            }

            if (message.kind !== `request` || this._running.has(message.id))
                return;

            this._execute(message);
        }
        async _execute(message) {
            const { id, method, payload } = message;
            const controller = new AbortController();
            this._running.set(id, controller);
            try {
                const handler = this._handlers.get(method);
                if (handler === undefined)
                    throw new Error(`Unknown worker method: ${method}`);

                const context = Object.freeze({
                    signal: controller.signal,
                    reportProgress: value => {
                        if (!controller.signal.aborted && !this._disposed)
                            this._post({ kind: `progress`, id, payload: value });
                    }
                });
                const result = await handler(payload, context);
                if (!controller.signal.aborted && !this._disposed) {
                    if (result instanceof WorkerTransfer) {
                        this._post({ kind: `result`, id, payload: result.value }, result.transfer);
                    }
                    else {
                        this._post({ kind: `result`, id, payload: result });
                    }
                }
            }
            catch (error) {
                if (!controller.signal.aborted && !this._disposed) {
                    try {
                        this._post({ kind: `error`, id, error: workerErrorRecord(error) });
                    }
                    catch {
                        //A closed endpoint cannot receive a failure response.
                    }
                }
            }
            finally {
                this._running.delete(id);
            }
        }
        dispose = () => {
            if (this._disposed)
                return;

            this._disposed = true;
            this._endpoint.removeEventListener(`message`, this._receive);
            for (const [id, controller] of this._running) {
                const error = workAbortError(`Worker server disposed.`);
                controller.abort(error);
                try {
                    this._post({ kind: `error`, id, error: workerErrorRecord(error) });
                }
                catch {
                    //The endpoint may already be closed.
                }
            }

            this._running.clear();
        };
    };

    //A queue owns one save/session lane. Its tickets are runtime-local fences;
    //commit IDs survive transport retries and are recorded with the durable write.
    const commitDeferred = () => {
        let resolve;
        let reject;
        const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
        promise.catch(() => {});
        return { promise, resolve, reject };
    };

    //Operational state is published only after the underlying queue or registry
    //transition is coherent. Observer exceptions must not turn a durable write
    //into an uncertain write or strand a pending ticket.
    const publishOperationalStatus = (owner, update) => {
        const resume = pauseNotifications();
        try {
            update();
        }
        finally {
            try {
                resume();
            }
            catch (error) {
                owner._lastStatusObserverError = error;
            }
        }
    };

    let WriteNotCommittedError = class WriteNotCommittedError extends Error {
        constructor(message, options) {
            super(message, options);
            this.name = `WriteNotCommittedError`;
        }
    };

    let PersistenceBlockedError = class PersistenceBlockedError extends Error {
        constructor(ticket, phase, cause) {
            super(`Persistence is blocked at an earlier write.`, { cause });
            this.name = `PersistenceBlockedError`;
            this.ticket = ticket;
            this.phase = phase;
        }
    };

    let OrderedCommitQueue = class OrderedCommitQueue {
        constructor({ write, readReceipt = null, sessionId = globalThis.crypto?.randomUUID?.() } = {}) {
            if (typeof write !== `function` || readReceipt !== null && typeof readReceipt !== `function`)
                throw new TypeError(`An ordered commit queue requires a writer and optional receipt reader.`);

            //A session ID must never be reused for a different write sequence.
            this.sessionId = requireSnapshotId(sessionId);
            this._write = write;
            this._readReceipt = readReceipt;
            this._queue = new Map();
            this._waiters = new Set();
            this._issued = 0n;
            this._durable = 0n;
            this._blocked = null;
            this._running = null;
            this._closed = false;
            this._closing = false;
            this._retrying = false;
            this._lastStatusObserverError = null;
            this._summary = new Variable(`Persistence.summary`, this._summaryValue(), { type: VariableType.RECORD });
        }

        get summary() { return this._summary.value; }
        get pendingCount() { return this.summary.pendingCount; }
        get issuedThrough() { return this.summary.issuedThrough; }
        get durableThrough() { return this.summary.durableThrough; }
        get blocked() { return this.summary.blocked; }
        get isClosed() { return this.summary.isClosed; }
        get lastStatusObserverError() { return this._lastStatusObserverError; }
        _summaryValue() {
            return Object.freeze({
                pendingCount: this._queue.size,
                issuedThrough: this._issued,
                durableThrough: this._durable,
                blocked: this._blocked,
                isClosed: this._closed || this._closing
            });
        }
        _publishStatus(entry = null, status = null, failure = null) {
            publishOperationalStatus(this, () => {
                if (entry !== null)
                    entry.status.value = Object.freeze({ status, failure });

                this._summary.value = this._summaryValue();
            });
        }
        _assertOpen() {
            assertOperationMutation();
            assertOutsideStateTransaction(`Persistence queue`);
            if (this._closed || this._closing)
                throw new Error(`Persistence queue is closed or closing.`);
        }
        commit(execute, { capture, prepare = value => value, record = true, onCaptured = null, acknowledge = null } = {}) {
            this._assertOpen();
            requireOperationFunction(execute, `Commit execution`);
            requireOperationFunction(capture, `Commit capture`);
            if (typeof prepare !== `function` || acknowledge !== null && typeof acknowledge !== `function`)
                throw new TypeError(`Commit preparation and acknowledgment must be functions.`);
            if (onCaptured !== null) requireOperationFunction(onCaptured, `Captured commit callback`);
            let logical = null, save = null, observerError = null;
            try {
                logical = transaction(execute, {
                    record,
                    prepareCommit: receipt => operationResult(capture(receipt.result)),
                    onCommit: ({ prepared, result, journal }) => {
                        logical = Object.freeze({ result, journal });
                        save = this.enqueue(() => prepare(prepared), { acknowledge });
                        if (onCaptured !== null) operationResult(onCaptured(save.ticket));
                    }
                });
            } catch (error) {
                if (!(error instanceof TransactionCommitError)) throw error;
                logical = error.receipt;
                observerError = error;
            }
            return Object.freeze({ result: logical.result, journal: logical.journal, committed: true,
                observerError, save, ticket: save?.ticket ?? null });
        }
        enqueue(prepare, { acknowledge = null } = {}) {
            this._assertOpen();
            if (typeof prepare !== `function` || acknowledge !== null && typeof acknowledge !== `function`)
                throw new TypeError(`A commit requires a preparation callback and optional acknowledgment.`);

            const sequence = ++this._issued;
            const attempt = commitDeferred();
            const durable = commitDeferred();
            const status = new Variable(`Persistence.ticket`, Object.freeze({ status: `queued`, failure: null }), { type: VariableType.RECORD });
            const ticket = Object.freeze({
                sequence, id: `${this.sessionId}/${sequence}`, durable: durable.promise,
                get status() { return status.value.status; },
                get failure() { return status.value.failure; }
            });
            const entry = { ticket, status, prepare, acknowledge, attempt, durable, prepared: false, payload: undefined, written: false, uncertain: false };
            this._queue.set(sequence, entry);
            const promise = this._attemptPromise(entry);
            this._kick();
            this._publishStatus();
            return promise;
        }
        _attemptPromise(entry) {
            Object.defineProperty(entry.attempt.promise, `ticket`, { value: entry.ticket });
            return entry.attempt.promise;
        }
        _kick() {
            if (this._running !== null || this._blocked !== null || !this._queue.size || this._closed)
                return;

            const running = Promise.resolve().then(() => this._drain());
            this._running = running;
            running.then(() => {
                if (this._running === running)
                    this._running = null;

                this._kick();
            }, error => {
                //Unexpected implementation failures must also stop the lane.
                if (this._running === running)
                    this._running = null;

                const entry = this._queue.values().next().value;
                if (entry !== undefined)
                    this._block(entry, `uncertain`, error);
            });
        }
        _block(entry, phase, error) {
            const blocked = new PersistenceBlockedError(entry.ticket, phase, error);
            blocked.message = `Persistence blocked: ${error?.message ?? String(error)}`;
            this._blocked = blocked;
            entry.attempt.reject(blocked);
            for (const waiter of this._waiters) {
                if (waiter.sequence >= entry.ticket.sequence) {
                    this._waiters.delete(waiter);
                    waiter.reject(blocked);
                }
            }

            this._publishStatus(entry, phase === `uncertain` ? `uncertain` : `failed`, blocked);
        }
        async _drain() {
            while (this._queue.size && this._blocked === null) {
                const entry = this._queue.values().next().value;
                try {
                    if (!entry.prepared) {
                        //Freeze the prepared representation once. Never recapture
                        //current runtime on a retry of this ticket.
                        entry.payload = await entry.prepare();
                        entry.prepared = true;
                    }
                }
                catch (error) {
                    this._block(entry, `notCommitted`, error);
                    return;
                }

                if (!entry.written) {
                    if (entry.uncertain) {
                        try {
                            if (this._readReceipt === null)
                                throw new Error(`The writer must reconcile the uncertain receipt before retry.`);

                            const found = await this._readReceipt(entry.ticket.id);
                            if (typeof found !== `boolean`)
                                throw new TypeError(`Receipt lookup must return a boolean.`);

                            entry.written = found;
                            entry.uncertain = false;
                        }
                        catch (error) {
                            this._block(entry, `uncertain`, error);
                            return;
                        }
                    }

                    if (!entry.written) {
                        try {
                            await this._write(entry.payload, entry.ticket.id);
                            entry.written = true;
                        }
                        catch (error) {
                            entry.uncertain = !(error instanceof WriteNotCommittedError);
                            this._block(entry, entry.uncertain ? `uncertain` : `notCommitted`, error);
                            return;
                        }
                    }
                }

                try {
                    //Acknowledgment is separate from the durable write. A local
                    //acknowledgment failure never causes a second storage write.
                    if (entry.acknowledge !== null)
                        await entry.acknowledge(entry.ticket);
                }
                catch (error) {
                    this._block(entry, `acknowledgment`, error);
                    return;
                }

                this._queue.delete(entry.ticket.sequence);
                this._durable = entry.ticket.sequence;
                entry.attempt.resolve(entry.ticket);
                entry.durable.resolve(entry.ticket);
                for (const waiter of this._waiters) {
                    if (waiter.sequence <= this._durable) {
                        this._waiters.delete(waiter);
                        waiter.resolve(waiter.sequence);
                    }
                }

                this._publishStatus(entry, `saved`);
            }
        }
        retry({ confirmedNotCommitted = false, confirmedCommitted = false } = {}) {
            this._assertOpen();
            if (typeof confirmedNotCommitted !== `boolean` || typeof confirmedCommitted !== `boolean` || confirmedNotCommitted && confirmedCommitted)
                throw new TypeError(`Choose at most one externally verified receipt outcome.`);

            if (this._blocked === null || this._retrying)
                throw new Error(`There is no blocked commit to retry.`);

            const entry = this._queue.values().next().value;
            if (confirmedNotCommitted || confirmedCommitted) {
                if (!entry.uncertain)
                    throw new Error(`External reconciliation applies only to uncertain writes.`);

                entry.uncertain = false;
                entry.written = confirmedCommitted;
            }

            entry.attempt = commitDeferred();
            const attempt = this._attemptPromise(entry);
            this._blocked = null;
            this._retrying = true;
            const previous = this._running;
            Promise.resolve(previous).then(() => {
                this._retrying = false;
                this._kick();
            }, () => {
                this._retrying = false;
                this._kick();
            });
            this._publishStatus(entry, `queued`);
            return attempt;
        }
        async drain() {
            //Wait for runnable work, not an indefinitely blocked head.
            while (this._running !== null || this._retrying) {
                await (this._running ?? Promise.resolve()).catch(() => {});
            }

            return Object.freeze({ issuedThrough: this._issued, durableThrough: this._durable, blocked: this._blocked });
        }
        async savedThrough(sequence = this._issued) {
            if (typeof sequence !== `bigint` || sequence < 0n || sequence > this._issued)
                throw new RangeError(`Unknown persistence fence.`);

            if (sequence <= this._durable)
                return sequence;

            if (this._blocked !== null)
                throw this._blocked;

            //Resolve at the requested boundary, even if later work stalls.
            const waiter = commitDeferred();
            this._waiters.add({ sequence, resolve: waiter.resolve, reject: waiter.reject });
            return waiter.promise;
        }
        async close() {
            this._assertOpen();
            this._closing = true;
            this._publishStatus();
            try {
                await this.savedThrough();
                if (this._queue.size)
                    throw new Error(`Cannot close a nonempty commit queue.`);

                this._closed = true;
            }
            finally {
                this._closing = false;
                this._publishStatus();
            }
        }
    };


    //Snapshot capture is synchronous; the queue retains the original capture
    //until its ordered durable write is acknowledged, including after failure.
    let SnapshotPersistence = class SnapshotPersistence {
        constructor(manager, store, { codec = SnapshotCodec, sessionId } = {}) {
            if (!(manager instanceof SnapshotManager) || typeof store?.write !== `function` || typeof store.read !== `function`)
                throw new TypeError(`Persistence requires a SnapshotManager and read/write store.`);

            if (typeof codec?.encode !== `function` || typeof codec.decode !== `function`)
                throw new TypeError(`Persistence requires an encode/decode codec.`);

            this.manager = manager;
            this.store = store;
            this.codec = codec;
            this._queue = new OrderedCommitQueue({
                sessionId,
                write: (payload, id) => this.store.write(payload, id),
                readReceipt: typeof store.readReceipt === `function` ? id => this.store.readReceipt(id) : null
            });
            this._closed = false;
            this._loading = false;
        }
        get summary() { return this._queue.summary; }
        get isClosed() { return this._queue.isClosed; }
        get lastStatusObserverError() { return this._queue.lastStatusObserverError; }
        get pendingCount() { return this._queue.pendingCount; }
        get issuedThrough() { return this._queue.issuedThrough; }
        get durableThrough() { return this._queue.durableThrough; }
        get blocked() { return this._queue.blocked; }
        _assertOpen() {
            assertOperationMutation();
            assertOutsideStateTransaction(`Persistence work`);
            if (this._closed || this._queue.isClosed)
                throw new Error(`Persistence is closed or closing.`);
        }
        save(groups) {
            this._assertOpen();
            if (this._loading)
                throw new Error(`Cannot save while loading runtime state.`);

            return this._enqueueSnapshot(this.manager.beginSave(groups));
        }
        _enqueueSnapshot(snapshot) {
            if (snapshot.empty)
                return Promise.resolve(Object.freeze({ snapshot, written: 0, ticket: null }));

            const attempt = this._queue.enqueue(() => this.codec.encode(snapshot), {
                acknowledge: () => {
                    if (!this.manager.completeSave(snapshot))
                        throw new Error(`The captured save no longer belongs to the active snapshot session.`);
                }
            });
            const result = attempt.then(ticket => Object.freeze({ snapshot, written: snapshot.size, ticket }));
            result.catch(() => {});
            Object.defineProperty(result, `ticket`, { value: attempt.ticket });
            return result;
        }
        commit(callback, { record = true, onCaptured = null } = {}) {
            this._assertOpen();
            if (this._loading || this._queue.isClosed)
                throw new Error(`Cannot commit while loading or closing persistence.`);

            if (onCaptured !== null)
                requireOperationFunction(onCaptured, `Captured commit callback`);

            let save = null;
            let logical = null;
            let observerError = null;
            try {
                logical = transaction(callback, {
                    record,
                    prepareCommit: ({ groups }) => this.manager._prepareTransactionSave(groups),
                    onCommit: ({ prepared, result, journal }) => {
                        logical = Object.freeze({ result, journal });
                        save = this._enqueueSnapshot(this.manager._finalizeTransactionSave(prepared));
                        if (onCaptured !== null)
                            operationResult(onCaptured(save.ticket ?? null));
                    }
                });
            }
            catch (error) {
                if (!(error instanceof TransactionCommitError))
                    throw error;

                //A committed operation remains committed even if an observer fails.
                logical = error.receipt;
                observerError = error;
            }

            return Object.freeze({ result: logical.result, journal: logical.journal, committed: true, observerError, save, ticket: save?.ticket ?? null });
        }
        retry(options) {
            this._assertOpen();
            return this._queue.retry(options);
        }
        flush() {
            return this._queue.drain();
        }
        savedThrough(sequence = this.issuedThrough) {
            return this._queue.savedThrough(sequence);
        }
        saveThrough(groups) {
            this.save(groups).catch(() => {});
            return this.savedThrough();
        }
        async load(groups, { requireAll = true } = {}) {
            this._assertOpen();
            if (this._loading)
                throw new Error(`A persistence load is already running.`);

            const ids = groups === undefined ? undefined : [...this.manager._ids(groups)];
            const revision = this.manager._revision;
            this._loading = true;
            try {
                await this.savedThrough();
                const encoded = await this.store.read(ids);
                const records = await this.codec.decode(encoded, this.manager);
                if (!Array.isArray(records) || records.some(record => record.deleted))
                    throw new Error(`A store read must return live records.`);

                if (ids !== undefined) {
                    const found = new Set(records.map(record => record.id));
                    const requested = new Set(ids);
                    if (records.some(record => !requested.has(record.id)) || requireAll && ids.some(id => !found.has(id)))
                        throw new Error(`The store did not return the requested groups.`);
                }

                if (this.manager._revision !== revision)
                    throw new Error(`Runtime changed while the load was pending.`);

                return this.manager.restore(records, { clean: true });
            }
            finally {
                this._loading = false;
            }
        }
        async close() {
            this._assertOpen();
            if (this._loading)
                throw new Error(`Cannot close persistence during a load.`);

            await this._queue.close();
            this._closed = true;
            await this.store.close?.();
        }
    };

    //#region Portable record stores

    const validateStoredSnapshot = payload => {
        requireSnapshotFields(payload, [`version`, `records`]);
        if (payload.version !== 1)
            throw new TypeError(`Unsupported snapshot store version.`);

        const ids = new Set();
        for (const record of snapshotCollectionArray(payload.records)) {
            if (record?.deleted !== true && record?.deleted !== false)
                throw new TypeError(`Invalid snapshot deletion flag.`);

            requireSnapshotFields(record, record.deleted ? [`id`, `revision`, `deleted`] : [`id`, `revision`, `deleted`, `fields`]);
            requireSnapshotId(record.id);
            if (ids.has(record.id) || snapshotIntegerText(record.revision) < 0n)
                throw new TypeError(`Duplicate snapshot record or invalid revision.`);

            ids.add(record.id);
            if (!record.deleted)
                snapshotCollectionArray(record.fields);
        }

        return payload.records;
    };
    const snapshotStoreIds = ids => {
        if (ids === undefined)
            return undefined;

        if (!Array.isArray(ids))
            throw new TypeError(`Expected an array of selected record IDs.`);

        return [...new Set(ids.map(requireSnapshotId))];
    };

    let MemorySnapshotStore = class MemorySnapshotStore {
        constructor() {
            this._records = new Map();
            this._receipts = new Set();
        }
        async readReceipt(id) {
            return this._receipts.has(requireSnapshotId(id));
        }
        async write(payload, id = null) {
            if (id !== null && this._receipts.has(requireSnapshotId(id)))
                return;

            const records = structuredClone(validateStoredSnapshot(payload));
            for (const record of records) {
                if (record.deleted) {
                    this._records.delete(record.id);
                }
                else {
                    this._records.set(record.id, record);
                }
            }

            if (id !== null)
                this._receipts.add(id);
        }
        async read(ids) {
            const keys = snapshotStoreIds(ids);
            const records = keys === undefined ? [...this._records.values()] : keys.map(id => this._records.get(id)).filter(record => record !== undefined);
            return { version: 1, records: structuredClone(records) };
        }
    };

    let IndexedDBSnapshotStore = class IndexedDBSnapshotStore {
        constructor(database, namespace, { indexedDB = globalThis.indexedDB } = {}) {
            this.database = requireSnapshotId(database);
            this.namespace = requireSnapshotId(namespace);
            if (typeof indexedDB?.open !== `function`)
                throw new TypeError(`IndexedDB is not available.`);

            this._factory = indexedDB;
            this._connection = null;
            this._opening = null;
            this._closed = false;
        }
        async _open() {
            if (this._closed)
                throw new Error(`Snapshot store is closed.`);

            if (this._connection !== null)
                return this._connection;

            if (this._opening !== null)
                return this._opening;

            this._opening = new Promise((resolve, reject) => {
                const request = this._factory.open(this.database, 2);
                request.onupgradeneeded = () => {
                    const db = request.result;
                    if (!db.objectStoreNames.contains(`records`)) {
                        const store = db.createObjectStore(`records`, { keyPath: [`namespace`, `id`] });
                        store.createIndex(`byNamespace`, `namespace`);
                    }

                    if (!db.objectStoreNames.contains(`receipts`))
                        db.createObjectStore(`receipts`, { keyPath: [`namespace`, `id`] });
                };
                request.onerror = () => reject(request.error);
                request.onsuccess = () => {
                    const db = request.result;
                    if (this._closed) {
                        db.close();
                        reject(new Error(`Snapshot store closed while opening.`));
                        return;
                    }

                    db.onversionchange = () => {
                        db.close();
                        if (this._connection === db)
                            this._connection = null;
                    };
                    this._connection = db;
                    resolve(db);
                };
            }).finally(() => { this._opening = null; });
            return this._opening;
        }
        async write(payload, id = null) {
            const records = validateStoredSnapshot(payload);
            if (id !== null)
                requireSnapshotId(id);

            const db = await this._open();
            return new Promise((resolve, reject) => {
                const tx = db.transaction([`records`, `receipts`], `readwrite`, { durability: `strict` });
                let failure = null;
                tx.oncomplete = () => resolve();
                tx.onabort = () => reject(new WriteNotCommittedError(`Snapshot write was aborted.`, { cause: failure ?? tx.error }));
                const recordsStore = tx.objectStore(`records`);
                const receipts = tx.objectStore(`receipts`);
                const apply = () => {
                    try {
                        for (const record of records) {
                            if (record.deleted) {
                                recordsStore.delete([this.namespace, record.id]);
                            }
                            else {
                                recordsStore.put({ namespace: this.namespace, id: record.id, record });
                            }
                        }

                        if (id !== null)
                            receipts.put({ namespace: this.namespace, id });
                    }
                    catch (error) {
                        failure = error;
                        tx.abort();
                    }
                };
                if (id === null) {
                    apply();
                }
                else {
                    const request = receipts.get([this.namespace, id]);
                    request.onsuccess = () => {
                        if (request.result === undefined)
                            apply();
                    };
                }
            });
        }
        async readReceipt(id) {
            requireSnapshotId(id);
            const db = await this._open();
            return new Promise((resolve, reject) => {
                const tx = db.transaction(`receipts`, `readonly`);
                const request = tx.objectStore(`receipts`).get([this.namespace, id]);
                tx.oncomplete = () => resolve(request.result !== undefined);
                tx.onabort = () => reject(tx.error ?? new Error(`Receipt read was aborted.`));
            });
        }
        async read(ids) {
            const keys = snapshotStoreIds(ids);
            const db = await this._open();
            return new Promise((resolve, reject) => {
                const tx = db.transaction(`records`, `readonly`);
                let records = [];
                tx.oncomplete = () => resolve({ version: 1, records: records.filter(row => row !== undefined).map(row => row.record) });
                tx.onabort = () => reject(tx.error ?? new Error(`Snapshot read was aborted.`));
                const store = tx.objectStore(`records`);
                if (keys === undefined) {
                    const request = store.index(`byNamespace`).getAll(this.namespace);
                    request.onsuccess = () => { records = request.result; };
                }
                else {
                    records = new Array(keys.length);
                    for (let index = 0; index < keys.length; index++) {
                        const request = store.get([this.namespace, keys[index]]);
                        request.onsuccess = () => { records[index] = request.result; };
                    }
                }
            });
        }
        close() {
            this._closed = true;
            this._connection?.close();
            this._connection = null;
        }
    };

    //The actual worker owns the IndexedDB connection (or any other adapter).
    //No persistence-specific RPC timeout or silent full-save fallback exists.
    let WorkerSnapshotStore = class WorkerSnapshotStore {
        constructor(client, { prefix = `snapshots` } = {}) {
            if (!(client instanceof WorkerClient))
                throw new TypeError(`Expected a WorkerClient.`);

            this.client = client;
            this.prefix = requireSnapshotId(prefix);
        }
        write(payload, id = null) {
            return this.client.call(`${this.prefix}.write`, { payload, id });
        }
        readReceipt(id) {
            return this.client.call(`${this.prefix}.receipt`, id);
        }
        read(ids) {
            return this.client.call(`${this.prefix}.read`, ids);
        }
        close() {
            return this.client.call(`${this.prefix}.close`);
        }
        static handlers(store, prefix = `snapshots`) {
            requireSnapshotId(prefix);
            return {
                [`${prefix}.write`]: request => store.write(request.payload, request.id),
                [`${prefix}.receipt`]: id => {
                    if (typeof store.readReceipt !== `function`)
                        throw new Error(`The worker store does not support receipt lookup.`);

                    return store.readReceipt(id);
                },
                [`${prefix}.read`]: ids => store.read(ids),
                [`${prefix}.close`]: () => store.close?.()
            };
        }
    };

    //#endregion Portable record stores

    //A runner binding identifies one immutable action record. The application
    //adapter owns registration, atomic domain mutation/capture, and durability.
    //The default adapter uses ordinary SnapshotPersistence; EA need not do so.

    let SnapshotActionPersistenceAdapter = class SnapshotActionPersistenceAdapter {
        constructor(persistence) {
            if (!(persistence instanceof SnapshotPersistence))
                throw new TypeError(`Expected SnapshotPersistence.`);

            this.persistence = persistence;
            this.manager = persistence.manager;
            this._groups = new WeakMap();
        }
        _attach(binding) {
            if (this.manager.getGroup(binding.key) !== undefined || this.manager._dirty.has(binding.key))
                throw new Error(`Duplicate persistent action group: ${binding.key}`);

            const group = this.manager.createGroup(binding.key);
            try {
                group.add(new SnapshotHelper(`action`, {
                    reversible: true,
                    get: () => binding.source.value,
                    prepare: binding.validate,
                    set: value => { binding.source.value = value; }
                }), { sources: [binding.source] });
                this._groups.set(binding, group);
                return group;
            }
            catch (error) {
                this.manager._discardUnpublishedGroup(group);
                throw error;
            }
        }
        registerLoaded(binding) {
            this._attach(binding);
        }
        validateRegistration(binding) {
            if (this.manager.getGroup(binding.key) !== undefined || this.manager._dirty.has(binding.key))
                throw new Error(`Duplicate persistent action group: ${binding.key}`);
        }
        commit(binding, execute, options) {
            if (this._groups.has(binding))
                return this.persistence.commit(execute, options);

            //A first begin/create uses a provisional registration. Do not expose
            //its pending record to an unrelated save after a clean rollback.
            //The pause is strictly synchronous, including rollback cleanup.
            const resume = pauseNotifications();
            let group;
            let receipt;
            let failure;
            let failed = false;
            try {
                group = this._attach(binding);
                receipt = this.persistence.commit(execute, options);
            }
            catch (error) {
                failed = true;
                failure = error;
                if (group !== undefined && !(error instanceof TransactionRollbackError) && !(error instanceof TransactionCommitError) && !group._published) {
                    try {
                        this.manager._discardUnpublishedGroup(group);
                        this._groups.delete(binding);
                    }
                    catch (cleanupError) {
                        failure = new TransactionRollbackError([error, cleanupError]);
                    }
                }
            }

            try {
                resume();
            }
            catch (error) {
                if (failed) {
                    failure = failure instanceof TransactionRollbackError
                        ? new TransactionRollbackError([...failure.errors, error])
                        : new AggregateError([failure, error], `Action attempt and notification failed.`);
                }
                else {
                    const errors = receipt.observerError === null ? [error] : [...receipt.observerError.errors, error];
                    receipt = Object.freeze({ ...receipt, observerError: new TransactionCommitError(receipt, errors) });
                }
            }

            if (failed)
                throw failure;

            return receipt;
        }
        status(binding, ticket) {
            const group = this._groups.get(binding);
            if (ticket === null)
                return group !== undefined && !group.dirty ? `saved` : `unsaved`;

            return ticket.status;
        }
    };

    //Persistent actions are distinct from Actions.Event occurrences. A record is
    //small, stable, and saved with the actual domain mutations it describes.
    const actionData = value => {
        encodeSnapshotValue(value); //Reject live references, cycles, unsupported values.
        return ownSnapshotValue(value);
    };
    //Compare the canonical typed wire representation, sorting only record
    //fields. Array order, explicit undefined, -0, native types and prototypes
    //remain significant. Never change or normalize the authored arguments.
    const canonicalActionValue = value => {
        const encoded = encodeSnapshotValue(value);
        const canonical = node => {
            if (!Array.isArray(node))
                return node;

            if (node[0] === `record`)
                return [node[0], node[1], node[2].map(([key, field]) => [key, canonical(field)]).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)];

            if (node[0] === `array`)
                return [node[0], node[1].map(canonical)];

            return node;
        };
        return canonical(encoded);
    };
    const sameActionData = (left, right) => JSON.stringify(canonicalActionValue(left)) === JSON.stringify(canonicalActionValue(right));
    const actionDecisionId = (id, step) => `${id}/decision/${step}`;
    const actionGroupId = (prefix, id) => `${prefix}/${encodeURIComponent(id)}`;

    //The record version describes the runner's wire schema. Definition versions
    //describe authored gameplay/provider contracts, not the storage codec.
    const persistentActionRecordVersion = 1;
    const requireActionVersion = (value, label) => {
        if (!Number.isSafeInteger(value) || value < 1)
            throw new TypeError(`${label} must be a positive safe integer.`);

        return value;
    };
    const actionErrorText = error => error?.message ?? String(error);
    const requireActionStep = value => {
        if (!Number.isSafeInteger(value) || value < 0)
            throw new TypeError(`Invalid action step.`);

        return value;
    };
    const requireActionChoices = choices => {
        const result = snapshotCollectionArray(choices).map(requireSnapshotId);
        if (!result.length || new Set(result).size !== result.length)
            throw new Error(`A decision needs distinct nonempty choice IDs.`);

        return result;
    };
    const requireActionFollowUp = entry => {
        requireSnapshotFields(entry, [`id`, `name`, `args`]);
        return { id: requireSnapshotId(entry.id), name: requireSnapshotId(entry.name), args: actionData(entry.args) };
    };

    let PersistentActionRunner = class PersistentActionRunner {
        constructor(persistence, { prefix = `actions`, idFactory = () => globalThis.crypto.randomUUID(), work = new WorkManager() } = {}) {
            const adapter = persistence instanceof SnapshotPersistence ? new SnapshotActionPersistenceAdapter(persistence) : persistence;
            if (typeof adapter?.commit !== `function` || typeof adapter.status !== `function` || !(work instanceof WorkManager))
                throw new TypeError(`Persistent actions need an action persistence adapter and WorkManager.`);

            requireOperationFunction(adapter.commit, `Action adapter commit`);
            requireOperationFunction(adapter.status, `Action adapter status`);
            if (adapter.registerLoaded !== undefined)
                requireOperationFunction(adapter.registerLoaded, `Action adapter load registration`);

            if (adapter.validateRegistration !== undefined)
                requireOperationFunction(adapter.validateRegistration, `Action adapter registration validation`);

            requireOperationFunction(idFactory, `Action ID factory`);
            this.adapter = adapter;
            this.prefix = requireSnapshotId(prefix);
            this._idFactory = idFactory;
            this.work = work;
            this._definitions = new Map();
            this._followUps = new Map();
            this._records = new Map();
            this._tickets = new Map();
            this._changing = new Set();
            this._jobs = new Map();
            this._disposed = false;
            this._fault = null;
            this._recordMembership = new BooleanVariable(`Action.recordsChanged`, false);
            this._lastStatusObserverError = null;
        }

        static get recordVersion() { return persistentActionRecordVersion; }
        static validateRecord(record, { definitions, followUps = {} } = {}) {
            const versions = (input, label) => {
                if (!input || typeof input !== `object` || Array.isArray(input))
                    throw new TypeError(`${label} must map names to definition versions.`);
                return new Map(Object.entries(input).map(([name, version]) =>
                    [requireSnapshotId(name), { version: requireActionVersion(version, label) }]));
            };
            const actions = versions(definitions, `Action definitions`);
            const validator = {
                _definition(name) {
                    const definition = actions.get(name);
                    if (!definition) throw new Error(`Unknown persistent action definition: ${name}`);
                    return definition;
                },
                _followUps: versions(followUps, `Follow-up definitions`)
            };
            return PersistentActionRunner.prototype._validateRecord.call(validator, record, record?.id);
        }
        get lastStatusObserverError() { return this._lastStatusObserverError; }
        _activityChanged(entry) {
            publishOperationalStatus(this, () => {
                entry.activity.value = !entry.activity.value;
            });
        }

        //#region Definitions and durable record validation

        _assertLive() {
            assertOperationMutation();
            assertOutsideStateTransaction(`Persistent action lifecycle`);
            if (this._disposed)
                throw new Error(`Persistent action runner is disposed.`);

            if (this._fault !== null)
                throw new Error(`The action session requires recovery before another transition.`, { cause: this._fault });
        }
        register(name, { version = 1, start, resume = null, reverse = null } = {}) {
            this._assertLive();
            requireSnapshotId(name);
            requireActionVersion(version, `Action definition version`);
            requireOperationFunction(start, `Action start`);
            if (resume !== null)
                requireOperationFunction(resume, `Action resume`);

            if (reverse !== null)
                requireOperationFunction(reverse, `Action reversal`);

            if (this._definitions.has(name))
                throw new Error(`Duplicate persistent action definition.`);

            this._definitions.set(name, Object.freeze({ version, start, resume, reverse }));
        }
        registerFollowUp(name, { version = 1, run, apply } = {}) {
            this._assertLive();
            requireSnapshotId(name);
            if (typeof run !== `function`)
                throw new TypeError(`Follow-up work requires a provider function.`);

            requireActionVersion(version, `Follow-up definition version`);
            requireOperationFunction(apply, `Follow-up result application`);
            if (this._followUps.has(name))
                throw new Error(`Duplicate follow-up definition.`);

            this._followUps.set(name, Object.freeze({ version, run, apply }));
        }
        _definition(name) {
            const definition = this._definitions.get(name);
            if (definition === undefined)
                throw new Error(`Unknown persistent action definition: ${name}`);

            return definition;
        }
        _validateRecord(record, id) {
            if (record?.schemaVersion !== persistentActionRecordVersion)
                throw new Error(`Unsupported persistent action record version; expected ${persistentActionRecordVersion}.`);

            requireSnapshotFields(record, [`schemaVersion`, `definitionVersion`, `id`, `name`, `args`, `step`, `state`, `progress`, `decision`, `responses`, `outcome`, `followUps`]);
            if (record.id !== id)
                throw new Error(`Action record ID does not match its group.`);

            requireSnapshotId(record.id);
            const definition = this._definition(record.name);
            if (record.definitionVersion !== definition.version)
                throw new Error(`Unsupported definition version for action ${record.name}; expected ${definition.version}.`);

            requireActionStep(record.step);
            if (![`pending`, `waiting`, `committed`, `cancelled`, `reversed`].includes(record.state))
                throw new Error(`Unknown persistent action state.`);

            if (record.state === `waiting`) {
                requireSnapshotFields(record.decision, [`id`, `choices`, `data`]);
                if (record.decision.id !== actionDecisionId(id, record.step) || !record.step)
                    throw new Error(`Invalid persistent decision identity.`);

                requireActionChoices(record.decision.choices);
            }
            else if (record.decision !== null) {
                throw new Error(`Only waiting actions have a current decision.`);
            }

            if ([`waiting`, `committed`, `reversed`].includes(record.state) && record.step < 1)
                throw new Error(`An advanced action requires a positive step.`);

            if (record.state !== `waiting` && record.progress !== null)
                throw new Error(`Only waiting actions retain progress.`);

            let lastStep = 0;
            for (const response of snapshotCollectionArray(record.responses)) {
                requireSnapshotFields(response, [`step`, `decisionId`, `choice`, `resultState`, `outcome`]);
                requireActionStep(response.step);
                if (response.step !== lastStep + 1 || response.step >= record.step || response.decisionId !== actionDecisionId(id, response.step))
                    throw new Error(`Invalid persistent decision receipt.`);

                requireSnapshotId(response.choice);
                if (![`waiting`, `committed`].includes(response.resultState) || response.resultState === `waiting` && response.outcome !== null)
                    throw new Error(`Invalid accepted decision outcome.`);

                const final = response.step === record.step - 1 && [`committed`, `reversed`].includes(record.state);
                if (response.resultState !== (final ? `committed` : `waiting`) || final && !sameActionData(response.outcome, record.outcome))
                    throw new Error(`Accepted decision receipt conflicts with the action outcome.`);

                lastStep = response.step;
            }

            if (record.responses.length !== Math.max(0, record.step - 1))
                throw new Error(`Persistent action decision history is incomplete.`);

            const followIds = new Set();
            for (const followUp of snapshotCollectionArray(record.followUps)) {
                requireSnapshotFields(followUp, [`id`, `name`, `definitionVersion`, `args`, `state`, `result`, `error`]);
                requireSnapshotId(followUp.id);
                const definition = this._followUps.get(followUp.name);
                if (followIds.has(followUp.id) || definition === undefined ||
                    ![`pending`, `failed`, `completed`, `cancelled`].includes(followUp.state))
                    throw new Error(`Invalid persistent follow-up record.`);

                if (followUp.definitionVersion !== definition.version)
                    throw new Error(`Unsupported definition version for follow-up ${followUp.name}; expected ${definition.version}.`);

                followIds.add(followUp.id);
                if (followUp.state === `failed` ? typeof followUp.error !== `string` : followUp.error !== null)
                    throw new Error(`Invalid follow-up failure state.`);

                if (followUp.state !== `completed` && followUp.result !== null)
                    throw new Error(`Unfinished follow-ups cannot contain a result.`);

                if (record.state === `reversed` && followUp.state !== `cancelled` && followUp.state !== `completed`)
                    throw new Error(`A reversed action cannot retain runnable follow-up work.`);
            }

            if (![`committed`, `reversed`].includes(record.state) && (record.outcome !== null || record.followUps.length))
                throw new Error(`Uncommitted actions cannot contain committed outcomes.`);

            if (record.state === `pending` && (record.step !== 0 || record.responses.length))
                throw new Error(`Pending action has already advanced.`);

            encodeSnapshotValue(record);
            return record;
        }
        _prepareRecord(record, loaded) {
            const id = record.id;
            this._validateRecord(record, id);
            if (this._records.has(id))
                throw new Error(`Duplicate persistent action occurrence.`);

            const value = new ValueVariable(`ActionRecord`, record, { type: VariableType.RECORD });
            const binding = Object.freeze({ id, key: actionGroupId(this.prefix, id), source: value, validate: row => this._validateRecord(row, id), loaded });
            operationResult(this.adapter.validateRegistration?.(binding));
            return { binding, value, loaded, registered: loaded, activity: new BooleanVariable(`Action.activityChanged`, false) };
        }
        _attachRecord(entry) {
            if (entry.loaded)
                operationResult(this.adapter.registerLoaded?.(entry.binding));

            this._records.set(entry.binding.id, entry);
            publishOperationalStatus(this, () => {
                this._recordMembership.value = !this._recordMembership.value;
            });
            return entry;
        }
        _registerRecord(record, loaded = false) {
            return this._attachRecord(this._prepareRecord(record, loaded));
        }
        registerLoaded(records) {
            this._assertLive();
            const selected = [];
            for (const row of records) {
                if (typeof row?.id !== `string` || !row.id.startsWith(this.prefix + `/`))
                    continue;

                requireSnapshotFields(row.values, [`action`]);
                const record = row.values.action;
                if (row.deleted || record === null || typeof record !== `object` || row.id !== actionGroupId(this.prefix, record.id))
                    throw new Error(`Invalid loaded action group.`);

                selected.push(record);
            }

            return this.registerLoadedActions(selected);
        }
        registerLoadedActions(records) {
            this._assertLive();
            const selected = snapshotCollectionArray(records);
            const seen = new Set();
            const prepared = selected.map(record => {
                if (seen.has(record?.id) || this._records.has(record?.id))
                    throw new Error(`Duplicate loaded action occurrence.`);

                const entry = this._prepareRecord(record, true);
                seen.add(entry.binding.id);
                return entry;
            });

            //Validate every version and complete binding before any registration.
            //The application adapter must preflight its own durable identity rules.
            publishOperationalStatus(this, () => {
                for (const entry of prepared) {
                    this._attachRecord(entry);
                }
            });

            return prepared.length;
        }
        get(id) {
            return this._records.get(id)?.value.value;
        }
        records() {
            //Membership is independent of the individual action's ticket state.
            this._recordMembership.value;
            return [...this._records.values()].map(entry => entry.value.value);
        }
        status(id) {
            const entry = this._entry(id);
            entry.activity.value;
            const record = entry.value.value;
            const ticket = this._tickets.get(id);
            const persisted = operationResult(this.adapter.status(entry.binding, ticket ?? null));
            if (![`unsaved`, `queued`, `saved`, `failed`, `uncertain`].includes(persisted))
                throw new Error(`Invalid action adapter persistence status: ${persisted}`);

            const jobs = this._jobs.get(id);
            return Object.freeze({ execution: record.state, persistence: persisted, ticket: ticket ?? null,
                followUps: Object.freeze(record.followUps.map(row => {
                    const job = jobs?.get(row.id);
                    //Read the actual reactive job state even after cancellation.
                    //The durable record takes precedence once completed/reversed.
                    const running = job !== undefined && [`queued`, `running`].includes(job.status) && job.isCurrent;
                    return Object.freeze({ id: row.id, state: running && record.state === `committed` && [`pending`, `failed`].includes(row.state) ? `running` : row.state });
                })) });
        }
        _entry(id) {
            const entry = this._records.get(id);
            if (entry === undefined)
                throw new Error(`Unknown action occurrence: ${id}`);

            return entry;
        }

        //#endregion Definitions and durable record validation

        //#region Logical transitions and duplicate decision receipts

        _commit(id, callback) {
            this._assertLive();
            if (this._changing.has(id))
                throw new Error(`Cannot recursively resolve the same occurrence.`);

            this._changing.add(id);
            const entry = this._entry(id);
            const before = entry.value.value;
            let invoked = false;
            let captured = null;
            let captureCalled = false;
            let adapterReturned = false;
            let accepting = true;
            let completedBody = false;
            let result;
            try {
                const receipt = operationResult(this.adapter.commit(entry.binding, () => {
                    if (!accepting || invoked)
                        throw new Error(`An action adapter must execute a transition exactly once, synchronously.`);

                    invoked = true;
                    result = operationResult(callback());
                    completedBody = true;
                    return result;
                }, {
                    onCaptured: ticket => {
                        if (!accepting || !completedBody || captureCalled || ticket === null || typeof ticket?.id !== `string` || typeof ticket.durable?.then !== `function`)
                            throw new Error(`Invalid action commit acknowledgment.`);

                        captureCalled = true;
                        captured = ticket;
                        entry.registered = true;
                        this._tickets.set(id, ticket);
                        this._activityChanged(entry);
                    }
                }));
                adapterReturned = true;
                if (!completedBody || !captureCalled || receipt?.committed !== true || receipt.ticket !== captured || receipt.result !== result || typeof receipt.save?.then !== `function` || !Object.hasOwn(receipt, `observerError`)) {
                    this._fault = new Error(`Action adapter did not return its committed capture receipt.`, { cause: receipt?.observerError });
                    throw this._fault;
                }

                entry.registered = true;
                return Object.freeze({ ...receipt, record: this.get(id), duplicate: false });
            }
            catch (error) {
                //A conforming adapter throws only before commit (or on an
                //explicitly uncertain rollback). Never retry a malformed adapter
                //outcome or one that has already captured a committed write.
                if (error instanceof TransactionRollbackError || error instanceof TransactionCommitError || captureCalled || adapterReturned || entry.value.value !== before)
                    this._fault = error;

                throw error;
            }
            finally {
                accepting = false;
                this._changing.delete(id);
            }
        }
        _existing(id, response = null) {
            return Object.freeze({ record: this.get(id), duplicate: true, response, ticket: this._tickets.get(id) ?? null });
        }
        _newRecord(name, args, id) {
            return { schemaVersion: persistentActionRecordVersion, definitionVersion: this._definition(name).version,
                id, name, args: actionData(args), step: 0, state: `pending`, progress: null, decision: null, responses: [], outcome: null, followUps: [] };
        }
        create(name, args, { id = this._idFactory() } = {}) {
            this._assertLive();
            this._definition(name);
            requireSnapshotId(id);
            const existing = this.get(id);
            if (existing !== undefined) {
                if (existing.name !== name || !sameActionData(existing.args, args))
                    throw new Error(`Occurrence ID was reused for different arguments.`);

                if (!this._entry(id).registered)
                    return this._commit(id, () => this.get(id));

                return this._existing(id);
            }

            this._registerRecord(this._newRecord(name, args, id));
            return this._commit(id, () => this.get(id));
        }
        begin(name, args, { id = this._idFactory(), context = undefined } = {}) {
            this._assertLive();
            this._definition(name);
            requireSnapshotId(id);
            const existing = this.get(id);
            if (existing !== undefined) {
                if (existing.name !== name || !sameActionData(existing.args, args))
                    throw new Error(`Occurrence ID was reused for different arguments.`);

                if (existing.state === `pending`)
                    return this.advance(id, context);

                if (existing.state === `cancelled` || existing.state === `reversed`)
                    throw new Error(`A cancelled or reversed action requires a new occurrence ID.`);

                return this._existing(id);
            }

            this._registerRecord(this._newRecord(name, args, id));
            return this.advance(id, context);
        }
        advance(id, context) {
            const entry = this._entry(id);
            const record = entry.value.value;
            if (record.state !== `pending`)
                return this._existing(id);

            return this._commit(id, () => this._transition(entry, record, this._definition(record.name).start(record.args, context, record), null));
        }
        resume(id, decisionId, choice, context) {
            this._assertLive();
            requireSnapshotId(decisionId);
            requireSnapshotId(choice);
            const entry = this._entry(id);
            const record = entry.value.value;
            const previous = record.responses.find(response => response.decisionId === decisionId);
            if (previous !== undefined) {
                if (previous.choice !== choice)
                    throw new Error(`Decision was already resolved with a different choice.`);

                return this._existing(id, previous);
            }

            if (record.state !== `waiting` || record.decision.id !== decisionId || !record.decision.choices.includes(choice))
                throw new Error(`Decision is stale or choice is not available.`);

            const definition = this._definition(record.name);
            if (definition.resume === null)
                throw new Error(`This action does not support a decision.`);

            return this._commit(id, () => this._transition(entry, record, definition.resume(record.args, record.progress, choice, context, record),
                { step: record.step, decisionId, choice }));
        }
        _transition(entry, record, transition, response) {
            transition = operationResult(transition);
            const step = record.step + 1;
            requireActionStep(step);
            const responses = response === null ? record.responses : [...record.responses, { ...response, resultState: transition?.state, outcome: transition?.state === `committed` ? actionData(transition.outcome) : null }];
            let next;
            if (transition?.state === `waiting`) {
                requireSnapshotFields(transition, [`state`, `progress`, `choices`, `data`]);
                if (this._definition(record.name).resume === null)
                    throw new Error(`A waiting action requires a resume handler.`);

                next = { ...record, step, responses, state: `waiting`, progress: actionData(transition.progress),
                    decision: { id: actionDecisionId(record.id, step), choices: requireActionChoices(transition.choices), data: actionData(transition.data) } };
            }
            else if (transition?.state === `committed`) {
                requireSnapshotFields(transition, [`state`, `outcome`, `followUps`]);
                const followUps = snapshotCollectionArray(transition.followUps).map(value => {
                    const row = requireActionFollowUp(value);
                    const definition = this._followUps.get(row.name);
                    if (definition === undefined)
                        throw new Error(`Unknown persistent follow-up definition: ${row.name}`);

                    return { ...row, definitionVersion: definition.version, state: `pending`, result: null, error: null };
                });
                next = { ...record, step, responses, state: `committed`, decision: null, progress: null,
                    outcome: actionData(transition.outcome), followUps };
            }
            else {
                throw new Error(`Action handlers must return a waiting or committed transition.`);
            }

            entry.value.value = this._validateRecord(next, record.id);
            return entry.value.value;
        }
        cancel(id) {
            const entry = this._entry(id);
            const record = entry.value.value;
            if (record.state === `cancelled`)
                return this._existing(id);

            if (record.state !== `pending` && record.state !== `waiting`)
                throw new Error(`Only unresolved actions can be cancelled.`);

            return this._commit(id, () => {
                entry.value.value = { ...record, state: `cancelled`, decision: null, progress: null };
                return entry.value.value;
            });
        }
        reverse(id, context) {
            const entry = this._entry(id);
            const record = entry.value.value;
            if (record.state === `reversed`)
                return this._existing(id);

            const definition = this._definition(record.name);
            if (record.state !== `committed` || definition.reverse === null)
                throw new Error(`The action cannot be reversed.`);

            const receipt = this._commit(id, () => {
                operationResult(definition.reverse(record, context));
                entry.value.value = { ...record, state: `reversed`, followUps: record.followUps.map(followUp =>
                    followUp.state === `completed` ? followUp : { ...followUp, state: `cancelled`, error: null }) };
                return entry.value.value;
            });
            //Cancellation is only a convenience. The durable reversal is the
            //authoritative permission check for every late result.
            for (const job of this._jobs.get(id)?.values() ?? []) {
                job.cancel(`Action was reversed.`);
            }

            return receipt;
        }

        //#endregion Logical transitions and duplicate decision receipts

        //#region Independently recoverable follow-up work

        _followUp(id, followUpId) {
            const record = this.get(id);
            return record?.state === `committed` ? record.followUps.find(row => row.id === followUpId) : undefined;
        }
        checkpointFollowUp(id, followUpId, update) {
            this._assertLive();
            requireOperationFunction(update, `Follow-up checkpoint`);
            const row = this._followUp(id, followUpId);
            if (!row || ![`pending`, `failed`].includes(row.state))
                throw new Error(`Only unfinished follow-up work can be checkpointed.`);
            if (this._jobs.get(id)?.get(followUpId)?.isCurrent)
                throw new Error(`Cannot checkpoint a running follow-up.`);
            return this._commit(id, () => {
                const args = actionData(operationResult(update(row.args, this.get(id))));
                this._replaceFollowUp(id, followUpId, { ...row, args, state: `pending`, error: null });
                return args;
            });
        }
        whenDurable(id) {
            const entry = this._entry(id);
            const ticket = this._tickets.get(id);
            if (ticket) return ticket.durable;
            if (entry.loaded && this.adapter.status(entry.binding, null) === `saved`)
                return Promise.resolve(null);
            return Promise.reject(new Error(`The action has no durable capture.`));
        }
        _sameFollowUp(id, followUpId, expected) {
            const current = this._followUp(id, followUpId);
            return current !== undefined && current.state === expected.state && current.name === expected.name && current.definitionVersion === expected.definitionVersion && sameActionData(current.args, expected.args);
        }
        _replaceFollowUp(id, followUpId, replacement) {
            const entry = this._entry(id);
            const record = entry.value.value;
            if (record.state !== `committed` || !record.followUps.some(row => row.id === followUpId))
                throw new Error(`Follow-up no longer belongs to a committed occurrence.`);

            entry.value.value = this._validateRecord({ ...record, followUps: record.followUps.map(row => row.id === followUpId ? replacement : row) }, id);
        }
        runFollowUp(id, followUpId, context) {
            this._assertLive();
            let row = this._followUp(id, followUpId);
            if (row === undefined || ![`pending`, `failed`].includes(row.state))
                throw new Error(`Follow-up is no longer pending or retryable.`);

            const definition = this._followUps.get(row.name);
            let jobs = this._jobs.get(id);
            if (jobs === undefined) {
                jobs = new Map();
                this._jobs.set(id, jobs);
            }

            const existing = jobs.get(followUpId);
            if (existing?.isCurrent)
                return existing;

            const key = `${actionGroupId(this.prefix, id)}/follow-up/${encodeURIComponent(followUpId)}`;
            const ticket = this._tickets.get(id);
            const entry = this._entry(id);
            if (ticket === undefined && (!entry.loaded || this.adapter.status(entry.binding, null) !== `saved`))
                throw new Error(`Restore the complete durable action state before starting a follow-up.`);

            const job = this.work.start(key, async work => {
                //A reloaded record has no pending ticket: it came from durable
                //storage. Otherwise wait for the exact captured action revision.
                if (ticket !== undefined)
                    await waitForActionDurability(ticket.durable, work.signal);

                work.throwIfCancelled();
                if (!this._sameFollowUp(id, followUpId, row))
                    throw workAbortError(`Follow-up was superseded.`);

                try {
                    const checkpoint = update => {
                        work.throwIfCancelled();
                        requireOperationFunction(update, `Follow-up checkpoint`);
                        if (!this._sameFollowUp(id, followUpId, row))
                            throw workAbortError(`Follow-up was reversed or superseded.`);
                        const receipt = this._commit(id, () => {
                            const args = actionData(operationResult(update(row.args, this.get(id))));
                            this._replaceFollowUp(id, followUpId, { ...row, args, state: `pending`, error: null });
                            return args;
                        });
                        row = this._followUp(id, followUpId);
                        return receipt;
                    };
                    const output = await definition.run(row.args, { signal: work.signal, reportProgress: work.reportProgress, checkpoint, context, occurrenceId: id });
                    work.throwIfCancelled();
                    return work.commit(() => {
                        if (!this._sameFollowUp(id, followUpId, row))
                            throw workAbortError(`Follow-up was reversed or superseded.`);

                        const receipt = this._commit(id, () => {
                            const result = actionData(operationResult(definition.apply(output, row.args, context, this.get(id))));
                            this._replaceFollowUp(id, followUpId, { ...row, state: `completed`, result, error: null });
                            return result;
                        });
                        if (receipt.observerError !== null)
                            throw receipt.observerError;

                        return receipt;
                    });
                }
                catch (error) {
                    if (!work.committed && work.isCurrent && this._sameFollowUp(id, followUpId, row) && !(error instanceof TransactionRollbackError)) {
                        this._commit(id, () => {
                            this._replaceFollowUp(id, followUpId, { ...row, state: `failed`, error: actionErrorText(error) });
                        });
                    }

                    throw error;
                }
            }, { replace: true });
            jobs.set(followUpId, job);
            const forget = () => {
                if (jobs.get(followUpId) !== job)
                    return;

                jobs.delete(followUpId);
                if (!jobs.size && this._jobs.get(id) === jobs)
                    this._jobs.delete(id);

                this._activityChanged(entry);
            };
            //Do not report a provider rejection as a status-observer exception.
            job.promise.then(forget, forget).catch(error => {
                this._lastStatusObserverError = error;
            });
            this._activityChanged(entry);
            return job;
        }
        dispose = () => {
            if (this._disposed)
                return;

            assertOperationMutation();
            assertOutsideStateTransaction(`Persistent action disposal`);
            this._disposed = true;
            for (const jobs of this._jobs.values()) {
                for (const job of jobs.values()) {
                    job.cancel(`Action runner disposed.`);
                }
            }

            const affected = [...this._jobs.keys()];
            this._jobs.clear();
            publishOperationalStatus(this, () => {
                for (const id of affected) {
                    this._activityChanged(this._entry(id));
                }
            });
        };

        //#endregion Independently recoverable follow-up work
    };

    const waitForActionDurability = (promise, signal) => {
        if (signal.aborted)
            return Promise.reject(workAbortError(signal.reason));

        return new Promise((resolve, reject) => {
            const abort = () => {
                signal.removeEventListener(`abort`, abort);
                reject(workAbortError(signal.reason));
            };
            signal.addEventListener(`abort`, abort, { once: true });
            promise.then(value => {
                signal.removeEventListener(`abort`, abort);
                resolve(value);
            }, error => {
                signal.removeEventListener(`abort`, abort);
                reject(error);
            });
        });
    };


    //Stable IDs are independent of array position, presentation and construction
    //order. Definitions are shared immutable owned data, runtime objects are not.
    const definitionTypeChecks = new Set();
    const registerDefinitionType = check => {
        assertOperationMutation();
        assertOutsideStateTransaction("Definition type registration");
        requireOperationFunction(check,"Definition type check");
        definitionTypeChecks.add(check);
        return () => definitionTypeChecks.delete(check);
    };
    let DefinitionRegistry = class DefinitionRegistry {
        constructor(name) {
            this.name = requireSnapshotId(name);
            this._entries = new ReactiveMap(`${name}.definitions`);
        }
        get size() { return this._entries.size; }
        has(id) { return this._entries.has(id); }
        get(id) { return this._entries.get(id); }
        require(id) {
            const value = this.get(id);
            if (value === undefined)
                throw new Error(`Unknown definition: ${id}`);

            return value;
        }
        register(id, definition) {
            requireSnapshotId(id);
            if (this.has(id))
                throw new Error(`Duplicate definition: ${id}`);

            //Own plain authored definitions, or accept already immutable library
            //definition instances (which may contain executable behavior).
            const data = [...definitionTypeChecks].some(check => check(definition)) ? Object.freeze(definition) : ownSnapshotValue(definition);
            if (data === undefined || data === null || typeof data !== `object`)
                throw new TypeError(`Definitions must be structured data or supported definitions.`);

            this._entries.set(id, data);
            return data;
        }
        entries() { return this._entries.entries(); }
        [Symbol.iterator]() { return this.entries(); }
    };

    const createRegistryReference = Symbol(`createRegistryReference`);

    let RegistryReference = class RegistryReference {
        constructor(token, registry, id, generation) {
            if (token !== createRegistryReference)
                throw new Error(`Create references through an InstanceRegistry.`);

            Object.defineProperties(this, {
                registry: { value: registry },
                id: { value: id, enumerable: true },
                generation: { value: generation, enumerable: true }
            });
            Object.freeze(this);
        }
        get value() {
            const entry = this.registry._entries.get(this.id);
            return entry?.generation === this.generation ? entry.instance : undefined;
        }
        get exists() { return this.value !== undefined; }
        get key() { return Object.freeze({ registry: this.registry.name, id: this.id }); }
        require() {
            const instance = this.value;
            if (instance === undefined)
                throw new Error(`Stale instance reference: ${this.id}`);

            return instance;
        }
    };

    let InstanceRegistry = class InstanceRegistry {
        constructor(name, { type, definitions = null, factory = null } = {}) {
            if (typeof type !== `function` || !type.prototype || type === Object || type === Array)
                throw new TypeError(`InstanceRegistry needs a specific instance class.`);

            if (definitions !== null && !(definitions instanceof DefinitionRegistry))
                throw new TypeError(`Expected a DefinitionRegistry.`);

            if (factory !== null)
                requireOperationFunction(factory, `Instance factory`);

            this.name = requireSnapshotId(name);
            Object.defineProperties(this, {
                instanceType: { value: type },
                definitions: { value: definitions },
                _factory: { value: factory }
            });
            this._entries = new ReactiveMap(`${name}.instances`);
            this._identities = new ReactiveMap(`${name}.identities`);
            this._generation = 0n;
            this._creating = new Set();
            this._disposed = false;
            this.onAdded = new Actions.Event(`${name} instance added`);
            this.onRemoved = new Actions.Event(`${name} instance removed`);
        }
        get size() { return this._entries.size; }
        has(id) { return this._entries.has(id); }
        get(id) { return this._entries.get(id)?.instance; }
        require(id) {
            const instance = this.get(id);
            if (instance === undefined)
                throw new Error(`Unknown instance: ${id}`);

            return instance;
        }
        idOf(instance) { return this._identities.get(instance); }
        reference(id) {
            const entry = this._entries.get(id);
            if (entry === undefined)
                throw new Error(`Unknown instance: ${id}`);

            return new RegistryReference(createRegistryReference, this, id, entry.generation);
        }
        definitionOf(id) { return this._entries.get(id)?.definition; }
        resolve(key) {
            requireSnapshotFields(key, [`registry`, `id`]);
            if (key.registry !== this.name)
                throw new Error(`Reference belongs to a different registry.`);

            return this.require(requireSnapshotId(key.id));
        }
        _assertLive() {
            assertOperationMutation();
            if (this._disposed)
                throw new Error(`Instance registry is disposed.`);
        }
        register(id, instance, { definitionId = null } = {}) {
            this._assertLive();
            requireSnapshotId(id);
            if (!(instance instanceof this.instanceType))
                throw new TypeError(`Instance does not match the registry's declared class.`);

            if (this.has(id) || this.idOf(instance) !== undefined)
                throw new Error(`Duplicate instance ID or identity.`);

            const definition = definitionId === null ? null : this.definitions?.require(definitionId);
            if (definitionId !== null && definition === undefined)
                throw new Error(`No definition registry was supplied.`);

            const entry = Object.freeze({ id, instance, definitionId, definition, generation: ++this._generation });
            return batch(() => {
                this._entries.set(id, entry);
                this._identities.set(instance, id);
                this.onAdded.call(entry);
                return instance;
            });
        }
        create(id, definitionId, context) {
            this._assertLive();
            requireSnapshotId(id);
            if (this._factory === null || this.definitions === null)
                throw new Error(`Registry creation requires a definition registry and factory.`);

            if (this.has(id) || this._creating.has(id))
                throw new Error(`Duplicate or recursive instance creation.`);

            const definition = this.definitions.require(definitionId);
            this._creating.add(id);
            try {
                const instance = operationResult(this._factory(definition, id, context));
                return this.register(id, instance, { definitionId });
            }
            finally {
                this._creating.delete(id);
            }
        }
        remove(id, { dispose = false } = {}) {
            this._assertLive();
            if (dispose)
                assertOutsideStateTransaction(`Irreversible instance disposal`);

            const entry = this._entries.get(id);
            if (entry === undefined)
                return undefined;

            return batch(() => {
                this._entries.delete(id);
                this._identities.delete(entry.instance);
                const errors = [];
                if (dispose && typeof entry.instance.dispose === `function`) {
                    try {
                        operationResult(entry.instance.dispose());
                    }
                    catch (error) {
                        errors.push(error);
                    }
                }

                try {
                    this.onRemoved.call(entry);
                }
                catch (error) {
                    errors.push(error);
                }

                throwActionErrors(errors, `Instance removal callbacks failed.`);
                return entry.instance;
            });
        }
        entries() { return [...this._entries].map(([id, entry]) => [id, entry.instance])[Symbol.iterator](); }
        [Symbol.iterator]() { return this.entries(); }
        dispose = ({ disposeInstances = false } = {}) => {
            if (this._disposed)
                return;

            this._assertLive();
            assertOutsideStateTransaction(`Instance registry disposal`);
            const errors = [];
            for (const id of this._entries.keys()) {
                try {
                    this.remove(id, { dispose: disposeInstances });
                }
                catch (error) {
                    errors.push(error);
                }
            }

            this._disposed = true;
            this.onAdded.dispose();
            this.onRemoved.dispose();
            throwActionErrors(errors, `Instance registry disposal failed.`);
        };
    };

    const globalIdentifierPattern = /^[A-Z][A-Za-z0-9_$]*$/;
    const localIdentifierPattern = /^[a-z][A-Za-z0-9_$]*$/;
    const requireGlobalIdentifier = (name) => {
        if (typeof name !== `string` || !globalIdentifierPattern.test(name))
            throw new TypeError(
                `Invalid global variable identifier '${name}'; expected an uppercase letter followed by letters, digits, '_' or '$'.`,
            );
        return name;
    };

    class GlobalVariableRegistration {
        constructor(variable) {
            this.variable = variable;
            Object.freeze(this);
        }
    }

    //Membership and replacement use the existing precise keyed collection graph.
    //Compiled references capture the registry and name, never a variable that can
    //be replaced. One keyed lookup needs no revision polling, permanent tombstone
    //cells, registration listeners, or allocation during an ordinary read.
    let GlobalVariableRegistry = class GlobalVariableRegistry {
        constructor(name = `Globals`) {
            if (typeof name !== `string` || !name.trim())
                throw new TypeError(`A global variable registry requires a name.`);
            this.name = name;
            this._variables = new ReactiveMap(`${name}.variables`, [], {
                keyType: VariableType.STRING,
                valueType: VariableType.reference(GlobalVariableRegistration),
            });
        }
        get size() {
            return this._variables.size;
        }
        has(name) {
            return this._variables.has(requireGlobalIdentifier(name));
        }
        get(name) {
            const registration = this._variables.get(requireGlobalIdentifier(name));
            if (registration === undefined)
                throw new ReferenceError(`Unresolved global variable '${name}' in '${this.name}'.`);
            return registration.variable;
        }
        read(name) {
            const variable = this.get(name);
            if (currentCalculation !== null || !(variable instanceof DependentVariable)) return variable.value;
            //An explicit registry read is also an explicit imperative read request.
            //Use RF's existing reader lifetime and release it before returning.
            const reader = new ManualVariable(variable);
            try {
                return reader.value;
            } finally {
                reader.dispose();
            }
        }
        write(name, value) {
            const variable = this.get(name);
            if (!(variable instanceof Variable)) throw new TypeError(`Global variable '${name}' is read-only.`);
            variable.value = value;
            return variable.value;
        }
        register(name, variable) {
            requireGlobalIdentifier(name);
            if (!(variable instanceof VariableBase)) throw new TypeError(`Global '${name}' must be an RF variable.`);
            if (this._variables.has(name))
                throw new Error(`Global variable '${name}' is already registered; use replace explicitly.`);
            const registration = new GlobalVariableRegistration(variable);
            this._variables.set(name, registration);
            const dispose = () => {
                if (this._variables.get(name) !== registration) return false;
                return this.remove(name, variable);
            };
            dispose.dispose = dispose;
            return dispose;
        }
        replace(name, variable) {
            requireGlobalIdentifier(name);
            if (!(variable instanceof VariableBase)) throw new TypeError(`Global '${name}' must be an RF variable.`);
            const previous = this.get(name);
            if (previous === variable) return previous;
            this._variables.set(name, new GlobalVariableRegistration(variable));
            return previous;
        }
        remove(name, expectedVariable) {
            requireGlobalIdentifier(name);
            const registration = this._variables.get(name);
            if (
                registration === undefined ||
                (expectedVariable !== undefined && registration.variable !== expectedVariable)
            )
                return false;
            return this._variables.delete(name);
        }
        clear() {
            this._variables.clear();
        }
        *entries() {
            for (const [name, registration] of this._variables.entries()) yield [name, registration.variable];
        }
        names() {
            return this._variables.keys();
        }
        [Symbol.iterator]() {
            return this.entries();
        }
        reference(name) {
            requireGlobalIdentifier(name);
            const registry = this;
            return Object.freeze({
                name,
                registry,
                get variable() {
                    return registry.get(name);
                },
                get value() {
                    return registry.read(name);
                },
                read: () => registry.read(name),
                write: (value) => registry.write(name, value),
            });
        }
    };

    const Globals = new GlobalVariableRegistry();


    //xoshiro128** with a deterministic string seed expansion. This is a simulation
    //generator, not cryptographic randomness. All four state words are persisted.
    const rotateRandomWord = (value, bits) => (value << bits | value >>> (32 - bits)) >>> 0;
    const seedRandomWords = seed => {
        if (typeof seed !== `string` && typeof seed !== `bigint` && !Number.isSafeInteger(seed))
            throw new TypeError(`Random seed must be a string, BigInt or safe integer.`);

        const text = `${typeof seed}:${String(seed)}`;
        let h = 2166136261;
        for (let index = 0; index < text.length; index++) {
            h = Math.imul(h ^ text.charCodeAt(index), 16777619) >>> 0;
        }

        const words = [];
        for (let index = 0; index < 4; index++) {
            h = (h + 0x9e3779b9) >>> 0;
            let word = h;
            word = Math.imul(word ^ word >>> 16, 0x21f0aaad);
            word = Math.imul(word ^ word >>> 15, 0x735a2d97);
            words.push((word ^ word >>> 15) >>> 0);
        }

        if (words.every(word => word === 0))
            words[0] = 1;

        return words;
    };
    const validateRandomWords = value => {
        snapshotCollectionArray(value);
        if (value.length !== 4 || value.some(word => !Number.isSafeInteger(word) || word < 0 || word > 0xffffffff) || value.every(word => word === 0))
            throw new TypeError(`Invalid xoshiro128 state.`);

        return value;
    };

    let SeededRandom = class SeededRandom {
        constructor(seed, { snapshot, beforeMutation } = {}) {
            installInstanceMutationGuard(this, beforeMutation);
            this._words = seedRandomWords(seed);
            this._revision = new IntegerVariable(`Random.revision`, 0);
            this._revision._collectionRevision = true;
            registerSnapshotOption(this, snapshot);
        }
        get state() {
            this._revision.value;
            return Object.freeze([...this._words]);
        }
        get snapshotSources() { return [this._revision]; }
        createSnapshotHelper(id) {
            return new SnapshotHelper(id, {
                reversible: true,
                get: () => this.state,
                prepare: validateRandomWords,
                set: value => { this.restore(value); }
            });
        }
        _replace(words) {
            assertOperationMutation();
            if (this._revision._isNotifying)
                throw new Error(`Cannot advance randomness during its notification.`);

            if (!replayingStateChange) assertInstanceMutation(this);
            if (needsStateJournal(this)) {
                const before = [...this._words];
                const after = [...words];
                recordStateChange(this, () => this._replace(before), () => this._replace(after),
                    { kind: `random`, source: this, before: Object.freeze(before), after: Object.freeze(after) });
            }

            this._words = [...words];
            markStateMutation(this);
            this._revision.value = this._revision.value === Number.MAX_SAFE_INTEGER ? 0 : this._revision.value + 1;
        }
        restore(state) {
            const next = validateRandomWords(state);
            if (!next.every((word, index) => word === this._words[index]))
                this._replace(next);

            return this;
        }
        nextUint32() {
            assertOperationMutation();
            const [a, b, c, d] = this._words;
            const result = Math.imul(rotateRandomWord(Math.imul(b, 5), 7), 9) >>> 0;
            const t = b << 9;
            const nc = c ^ a;
            const nd = d ^ b;
            const nb = b ^ nc;
            const na = a ^ nd;
            this._replace([na >>> 0, nb >>> 0, (nc ^ t) >>> 0, rotateRandomWord(nd, 11)]);
            return result;
        }
        next() {
            //53 random bits, uniform over representable multiples of 2^-53.
            return (this.nextUint32() >>> 5) * 67108864 / 9007199254740992 + (this.nextUint32() >>> 6) / 9007199254740992;
        }
        integer(minimum, maximum) {
            if (!Number.isSafeInteger(minimum) || !Number.isSafeInteger(maximum) || minimum > maximum)
                throw new RangeError(`Random integer bounds must be ordered safe integers.`);

            const width = BigInt(maximum) - BigInt(minimum) + 1n;
            if (width <= 0x100000000n) {
                const count = Number(width);
                const limit = Math.floor(0x100000000 / count) * count;
                let value;
                do {
                    value = this.nextUint32();
                } while (value >= limit);

                return minimum + value % count;
            }

            const range = 1n << 64n;
            const limit = range / width * width;
            let value;
            do {
                value = BigInt(this.nextUint32()) << 32n | BigInt(this.nextUint32());
            } while (value >= limit);

            return Number(BigInt(minimum) + value % width);
        }
        chance(probability) {
            if (typeof probability !== `number` || !Number.isFinite(probability) || probability < 0 || probability > 1)
                throw new RangeError(`Probability must be between zero and one.`);

            return probability === 1 || probability !== 0 && this.next() < probability;
        }
        choose(items) {
            if (!Array.isArray(items) || items.length === 0)
                throw new RangeError(`Choose from a nonempty array.`);

            return items[this.integer(0, items.length - 1)];
        }
        weighted(entries) {
            if (!Array.isArray(entries) || entries.length === 0)
                throw new RangeError(`Weighted choice requires entries.`);

            let total = 0;
            let last;
            for (const entry of entries) {
                if (!Array.isArray(entry) || entry.length !== 2 || !Number.isFinite(entry[1]) || entry[1] < 0)
                    throw new RangeError(`Each weighted entry requires a finite nonnegative weight.`);

                total += entry[1];
                if (entry[1] > 0)
                    last = entry[0];
            }

            if (!(total > 0) || !Number.isFinite(total))
                throw new RangeError(`Total weight must be finite and positive.`);

            let remaining = this.next() * total;
            for (const [value, weight] of entries) {
                if (weight > 0 && remaining < weight)
                    return value;

                remaining -= weight;
            }

            return last;
        }
        shuffle(items) {
            if (!Array.isArray(items))
                throw new TypeError(`Shuffle requires an array.`);

            const result = [...items];
            for (let index = result.length - 1; index > 0; index--) {
                const other = this.integer(0, index);
                [result[index], result[other]] = [result[other], result[index]];
            }

            return result;
        }
    };

    //Binary min-heap; cancellation removes by handle in O(log n), not by scanning.
    const compareTimelineEvents = (left, right) => left.time.compareTo(right.time) || left.priority - right.priority || (left.order < right.order ? -1 : left.order > right.order ? 1 : 0);

    let EventTimeline = class EventTimeline {
        constructor({ time = 0, maxEventsPerAdvance = 10000, handlers = {}, snapshot, beforeMutation } = {}) {
            installInstanceMutationGuard(this, beforeMutation);
            this._time = new FractionVariable(`Timeline.timeState`, operationTime(time));
            this._queueRevision = new IntegerVariable(`Timeline.queueRevision`, 0);
            this._queueRevision._collectionRevision = true;
            this._handlers = new Map(Object.entries(handlers));
            for (const [name, callback] of this._handlers) {
                requireSnapshotId(name);
                requireOperationFunction(callback, `Named timeline handler`);
            }
            this._heap = [];
            this._entries = new Map();
            this._failed = new Map();
            this._order = 0n;
            this._running = false;
            this._disposed = false;
            this._limit = requireOperationLimit(maxEventsPerAdvance);
            this.time = new FractionDependentVariable(`Timeline.time`, () => this.now);
            registerSnapshotOption(this, snapshot);
        }

        get snapshotSources() { return [this._time, this._queueRevision]; }
        _queueChanged() {
            markStateMutation(this);
            this._queueRevision.value = this._queueRevision.value === Number.MAX_SAFE_INTEGER ? 0 : this._queueRevision.value + 1;
        }
        createSnapshotHelper(id) {
            return new SnapshotHelper(id, {
                reversible: true,
                get: () => {
                    if (this._disposed || this._running && currentStateTransaction === null)
                        throw new Error(`Capture a timeline at a committed event boundary.`);

                    const capture = entry => {
                        if (entry.named === null)
                            throw new Error(`Anonymous timeline events cannot be persisted.`);

                        return { time: entry.time, priority: entry.priority, order: entry.order, name: entry.named.name, payload: entry.named.payload, failurePolicy: entry.failurePolicy };
                    };
                    return { time: this.now, order: this._order, events: this._heap.map(capture), failed: [...this._failed.values()].map(row => ({ event: capture(row.entry), error: row.error, uncertain: row.uncertain })) };
                },
                prepare: value => {
                    requireSnapshotFields(value, [`time`, `order`, `events`, `failed`]);
                    if (this._running || this._disposed || this._queueRevision._isNotifying || this._time._isNotifying)
                        throw new Error(`Cannot restore a mutating or disposed timeline.`);

                    const time = operationTime(value.time);
                    if (typeof value.order !== `bigint` || value.order < 0n)
                        throw new TypeError(`Invalid timeline order counter.`);

                    const orders = new Set();
                    const prepareEntry = (row, failed = false) => {
                        requireSnapshotFields(row, [`time`, `priority`, `order`, `name`, `payload`, `failurePolicy`]);
                        const due = operationTime(row.time);
                        const handler = this._handlers.get(row.name);
                        if (handler === undefined || !failed && due.compareTo(time) < 0 || !Number.isSafeInteger(row.priority) || typeof row.order !== `bigint` || row.order < 1n || row.order > value.order || orders.has(row.order) || ![`retry`, `record`].includes(row.failurePolicy))
                            throw new Error(`Invalid saved timeline event.`);

                        orders.add(row.order);
                        const named = Object.freeze({ name: row.name, payload: ownSnapshotValue(row.payload) });
                        return this._createEntry(due, event => handler(named.payload, event), row.priority, row.order, named, row.failurePolicy);
                    };
                    const entries = snapshotCollectionArray(value.events).map(row => prepareEntry(row));
                    const failed = snapshotCollectionArray(value.failed).map(row => {
                        requireSnapshotFields(row, [`event`, `error`, `uncertain`]);
                        if (typeof row.error !== `string` || typeof row.uncertain !== `boolean`)
                            throw new TypeError(`Invalid timeline failure record.`);

                        return { entry: prepareEntry(row.event, true), error: row.error, uncertain: row.uncertain };
                    });
                    entries.sort(compareTimelineEvents);
                    return { time, order: value.order, entries, failed };
                },
                set: value => {
                    assertInstanceMutation(this);
                    this._replaceQueue(value.entries, value.order, value.failed);
                    this._time.value = value.time;
                }
            });
        }
        _replaceQueue(entries, order, failed = []) {
            if (needsStateJournal(this)) {
                const before = [...this._heap];
                const previousOrder = this._order;
                const next = [...entries];
                const previousFailed = [...this._failed.values()];
                recordStateChange(this, () => this._replaceQueue(before, previousOrder, previousFailed), () => this._replaceQueue(next, order, failed),
                    { kind: `timelineRestore`, source: this });
            }

            for (const entry of this._heap) {
                entry.index = -1;
            }

            this._heap = [...entries];
            this._failed = new Map(failed.map(row => [row.entry.order, row]));
            this._entries = new Map();
            this._order = order;
            for (let index = 0; index < this._heap.length; index++) {
                const entry = this._heap[index];
                entry.index = index;
                this._entries.set(entry.handle, entry);
            }

            this._queueChanged();
        }
        get now() { return this._time.value; }
        get size() { this._queueRevision.value; return this._heap.length; }
        get nextTime() { this._queueRevision.value; return this._heap[0]?.time ?? null; }
        get isDisposed() { return this._disposed; }
        _assertLive() {
            assertOperationMutation();
            if (this._disposed)
                throw new Error(`Timeline is disposed.`);

            if (this._queueRevision._isNotifying || this._time._isNotifying)
                throw new Error(`Cannot change a timeline during its notification.`);
        }
        _swap(a, b) {
            [this._heap[a], this._heap[b]] = [this._heap[b], this._heap[a]];
            this._heap[a].index = a;
            this._heap[b].index = b;
        }
        _up(index) {
            while (index > 0) {
                const parent = (index - 1) >> 1;
                if (compareTimelineEvents(this._heap[parent], this._heap[index]) <= 0)
                    break;

                this._swap(parent, index);
                index = parent;
            }
        }
        _down(index) {
            while (true) {
                const left = index * 2 + 1;
                if (left >= this._heap.length)
                    return;

                const right = left + 1;
                const child = right < this._heap.length && compareTimelineEvents(this._heap[right], this._heap[left]) < 0 ? right : left;
                if (compareTimelineEvents(this._heap[index], this._heap[child]) <= 0)
                    return;

                this._swap(index, child);
                index = child;
            }
        }
        _remove(entry) {
            if (needsStateJournal(this)) {
                recordStateChange(this, () => this._insert(entry), () => this._remove(entry), { kind: `timelineRemove`, source: this, order: entry.order });
            }

            const index = entry.index;
            const last = this._heap.pop();
            this._entries.delete(entry.handle);
            entry.index = -1;
            if (last === entry) {
                this._queueChanged();
                return;
            }

            this._heap[index] = last;
            last.index = index;
            if (index > 0 && compareTimelineEvents(last, this._heap[(index - 1) >> 1]) < 0) {
                this._up(index);
            }
            else {
                this._down(index);
            }

            this._queueChanged();
        }
        scheduleAt(time, callback, options = {}) {
            return this._schedule(time, callback, options, null);
        }
        scheduleNamedAt(time, name, payload, options = {}) {
            this._assertLive();
            const handler = this._handlers.get(name);
            if (handler === undefined)
                throw new Error(`Unknown timeline handler: ${name}`);

            const named = Object.freeze({ name, payload: ownSnapshotValue(payload) });
            return this._schedule(time, event => handler(named.payload, event), options, named);
        }
        scheduleNamedAfter(delay, name, payload, options) {
            return this.scheduleNamedAt(this.now.add(operationTime(delay)), name, payload, options);
        }
        _schedule(time, callback, { priority = 0, failurePolicy = `retry` } = {}, named) {
            this._assertLive();
            const due = operationTime(time);
            if (due.compareTo(this.now) < 0)
                throw new RangeError(`Cannot schedule an event in the past.`);

            if (!Number.isSafeInteger(priority))
                throw new TypeError(`Event priority must be a safe integer.`);

            if (![`retry`, `record`].includes(failurePolicy))
                throw new TypeError(`Unknown named-event failure policy.`);

            requireOperationFunction(callback, `Timeline event`);
            assertInstanceMutation(this);
            const entry = this._createEntry(due, callback, priority, ++this._order, named, failurePolicy);
            this._insert(entry);
            return entry.handle;
        }
        _insert(entry) {
            if (needsStateJournal(this)) {
                recordStateChange(this, () => this._remove(entry), () => this._insert(entry), { kind: `timelineInsert`, source: this, order: entry.order });
            }

            entry.index = this._heap.length;
            this._entries.set(entry.handle, entry);
            this._heap.push(entry);
            this._up(entry.index);
            this._queueChanged();
        }
        _createEntry(due, callback, priority, order, named, failurePolicy = `retry`) {
            const entry = { time: due, priority, order, callback, named, failurePolicy, index: -1, handle: null };
            const handle = Object.freeze({
                time: due,
                order,
                get pending() { return entry.index !== -1; },
                cancel: () => this.cancel(handle),
                dispose: () => this.cancel(handle)
            });
            entry.handle = handle;
            return entry;
        }
        scheduleAfter(delay, callback, options) {
            return this.scheduleAt(this.now.add(operationTime(delay)), callback, options);
        }
        cancel(handle) {
            if (this._disposed)
                return false;

            this._assertLive();
            const entry = this._entries.get(handle);
            if (entry === undefined)
                return false;

            assertInstanceMutation(this);
            this._remove(entry);
            return true;
        }
        get failedEvents() {
            this._queueRevision.value;
            return Object.freeze([...this._failed.values()].map(row => Object.freeze({
                order: row.entry.order, name: row.entry.named.name, time: row.entry.time, payload: row.entry.named.payload,
                error: row.error, uncertain: row.uncertain
            })));
        }
        retryFailed(order) {
            this._assertLive();
            assertOutsideStateTransaction(`Failed event recovery`);
            if (this._running)
                throw new Error(`Recover failed events between advances.`);

            const row = this._failed.get(order);
            if (row === undefined || row.uncertain)
                throw new Error(`Unknown failed event or unresolved rollback.`);

            const entry = row.entry;
            const due = entry.time.compareTo(this.now) < 0 ? this.now : entry.time;
            assertInstanceMutation(this);
            const retry = this._createEntry(due, entry.callback, entry.priority, entry.order, entry.named, entry.failurePolicy);
            batch(() => {
                this._failed.delete(order);
                this._insert(retry);
            });
            return retry.handle;
        }
        discardFailed(order) {
            this._assertLive();
            assertOutsideStateTransaction(`Failed event recovery`);
            if (this._running)
                throw new Error(`Recover failed events between advances.`);

            if (!this._failed.has(order))
                return false;

            assertInstanceMutation(this);
            this._failed.delete(order);
            this._queueChanged();
            return true;
        }
        advanceTo(time) {
            this._assertLive();
            assertOutsideStateTransaction(`Timeline advancement`);
            const target = operationTime(time);
            if (this._running || target.compareTo(this.now) < 0)
                throw new Error(`Cannot recursively advance or move a timeline backwards.`);

            if ([...this._failed.values()].some(row => row.uncertain))
                throw new Error(`Resolve the uncertain timeline rollback before advancing.`);

            assertInstanceMutation(this);
            this._running = true;
            let count = 0;
            try {
                while (this._heap.length && this._heap[0].time.compareTo(target) <= 0) {
                    if (count === this._limit)
                        throw new RangeError(`Timeline event limit reached; later events remain pending.`);

                    const entry = this._heap[0];
                    const execute = () => {
                        this._remove(entry);
                        this._time.value = entry.time;
                        operationResult(entry.callback(Object.freeze({ timeline: this, time: entry.time, priority: entry.priority })));
                    };
                    if (entry.named === null) {
                        //Anonymous callbacks retain their legacy one-shot semantics.
                        batch(execute);
                    }
                    else {
                        try {
                            transaction(execute, { record: false });
                        }
                        catch (error) {
                            if (error instanceof TransactionCommitError)
                                throw error; //Consumed: never retry committed effects.

                            if (entry.failurePolicy === `record` || error instanceof TransactionRollbackError) {
                                batch(() => {
                                    this._failed.set(entry.order, { entry, error: error?.message ?? String(error), uncertain: error instanceof TransactionRollbackError });
                                    if (entry.index !== -1)
                                        this._remove(entry);
                                    else
                                        this._queueChanged();
                                });
                            }

                            //Stop this advance. Retry never spins at the same time.
                            throw error;
                        }
                    }

                    count++;
                }

                this._time.value = target;
                return count;
            }
            finally {
                this._running = false;
            }
        }
        advance(elapsed) {
            return this.advanceTo(this.now.add(operationTime(elapsed)));
        }
        advanceNext() {
            this._assertLive();
            return this.nextTime === null ? 0 : this.advanceTo(this.nextTime);
        }
        clear() {
            this._assertLive();
            assertOutsideStateTransaction(`Timeline clear`);
            assertInstanceMutation(this);
            this._clear();
        }
        _clear() {
            if (this._heap.length === 0 && this._failed.size === 0)
                return;

            for (const entry of this._heap) {
                entry.index = -1;
            }

            this._heap.length = 0;
            this._entries.clear();
            this._failed.clear();
            this._queueChanged();
        }
        dispose = () => {
            if (this._disposed)
                return;

            this._assertLive();
            if (this._running)
                throw new Error(`Cannot dispose a running timeline.`);

            assertOutsideStateTransaction(`Timeline dispose`);
            //Retiring an owner is cleanup, not admission of new simulation work.
            this._clear();
            this._disposed = true;
        };
    };

    //#region Resource arithmetic

    const resourceAmount = (a, value, nonnegative = false) => {
        const amount = a.input(value);
        if (nonnegative && amount.compareTo(a.zero) < 0)
            throw new RangeError(`Resource amounts must be nonnegative.`);

        return amount;
    };

    const clampResourceAmount = (amount, minimum, maximum) => {
        if (amount.compareTo(minimum) < 0)
            return minimum;

        if (maximum !== null && amount.compareTo(maximum) > 0)
            return maximum;

        return amount;
    };

    const roundResourceInteger = (value, mode) => {
        const n = BigInt(value.numerator);
        const d = BigInt(value.denominator);
        let whole = n / d;
        const remainder = n % d;
        if (mode === `floor` && remainder < 0n || mode === `ceil` && remainder > 0n)
            whole += remainder < 0n ? -1n : 1n;

        if (mode === `nearest` && (remainder > 0n && remainder * 2n >= d || remainder < 0n && -remainder * 2n > d))
            whole += remainder < 0n ? -1n : 1n;

        return FractionBase.from(whole);
    };

    //#endregion Resource arithmetic

    let Resource = class Resource {
        constructor(name, { type, initial, minimum = 0, maximum = null, boundsPolicy = `clamp`, rounding = `nearest`, regeneration = null, snapshot } = {}) {
            const a = createNumericArithmetic(type);
            if (![`clamp`, `preserveRatio`, `preserveMissing`].includes(boundsPolicy))
                throw new TypeError(`Unknown resource bounds policy.`);

            if (![`nearest`, `floor`, `ceil`, `trunc`].includes(rounding))
                throw new TypeError(`Unknown integer rounding policy.`);

            const min = resourceAmount(a, minimum);
            const max = maximum === null ? null : resourceAmount(a, maximum);
            this._validateBounds(min, max);
            const value = initial === undefined ? min : resourceAmount(a, initial);
            if (!clampResourceAmount(value, min, max).equals(value))
                throw new RangeError(`Initial resource amount is outside its bounds.`);

            Object.defineProperties(this, {
                name: { value: name, enumerable: true },
                amountType: { value: type, enumerable: true },
                boundsPolicy: { value: boundsPolicy, enumerable: true },
                rounding: { value: rounding, enumerable: true },
                _arithmetic: { value: a }
            });
            this._amount = new Variable(`${name}.amount`, a.publish(value), { type });
            this._minimum = new Variable(`${name}.minimum`, a.publish(min), { type });
            this._maximum = new Variable(`${name}.maximum`, max === null ? null : a.publish(max), { type: VariableType.nullable(type) });
            this._initial = this._amount.value;
            this._changing = false;
            this._regenRemainderState = new FractionVariable(`${name}.regenRemainder`, operationZeroTime);
            this._regenDelayState = new FractionVariable(`${name}.regenDelay`, operationZeroTime);
            this._regeneration = this._createRegeneration(regeneration);
            this.current = new DependentVariable(`${name}.current`, () => this.amount, { type });
            this.minimum = new DependentVariable(`${name}.min`, () => this.min, { type });
            this.maximum = new DependentVariable(`${name}.max`, () => this.max, { type: VariableType.nullable(type) });
            this.available = new DependentVariable(`${name}.available`, () => a.publish(a.input(this.amount).subtract(a.input(this.min))), { type });
            this.isEmpty = new BooleanDependentVariable(`${name}.empty`, () => a.input(this.amount).equals(a.input(this.min)));
            this.isFull = new BooleanDependentVariable(`${name}.full`, () => this.max !== null && a.input(this.amount).equals(a.input(this.max)));
            this.fillRatio = new DependentVariable(`${name}.fillRatio`, () => {
                const maximum = this.max;
                if (maximum === null)
                    return null;

                const min = a.input(this.min);
                const width = a.input(maximum).subtract(min);
                return width.isZero ? 1 : Math.max(0, Math.min(1, a.approximate(a.input(this.amount).subtract(min).divide(width))));
            }, { type: VariableType.nullable(VariableType.NUMBER) });
            this.onChanged = new Actions.Event(`${name} resource changed`);
            this.onEmpty = new Actions.Event(`${name} resource empty`);
            this.onFull = new Actions.Event(`${name} resource full`);
            registerSnapshotOption(this, snapshot);
        }

        get amount() { return this._amount.value; }
        get min() { return this._minimum.value; }
        get max() { return this._maximum.value; }
        get regenerationDelayRemaining() { return this._regenDelay; }
        get _regenDelay() { return this._regenDelayState.value; }
        set _regenDelay(value) { this._regenDelayState.value = value; }
        get _regenRemainder() { return this._regenRemainderState.value; }
        set _regenRemainder(value) { this._regenRemainderState.value = value; }

        get snapshotSources() {
            return [this._amount, this._minimum, this._maximum, this._regenDelayState, this._regenRemainderState];
        }
        createSnapshotHelper(id) {
            return new SnapshotHelper(id, {
                reversible: true,
                get: () => ({ amount: this.amount, minimum: this.min, maximum: this.max, delay: this._regenDelay, carry: this._regenRemainder }),
                prepare: value => {
                    requireSnapshotFields(value, [`amount`, `minimum`, `maximum`, `delay`, `carry`]);
                    if (this._changing || this.snapshotSources.some(source => source._isNotifying))
                        throw new Error(`Cannot restore a resource during its mutation or notification.`);

                    const a = this._arithmetic;
                    const amount = a.input(value.amount);
                    const min = a.input(value.minimum);
                    const max = value.maximum === null ? null : a.input(value.maximum);
                    this._validateBounds(min, max);
                    if (!clampResourceAmount(amount, min, max).equals(amount))
                        throw new RangeError(`Saved resource amount is outside its bounds.`);

                    const delay = operationTime(value.delay);
                    const carry = operationTime(value.carry);
                    if (this._regeneration === null && (!delay.isZero || !carry.isZero) || this._regeneration !== null && delay.compareTo(this._regeneration.delay) > 0 ||
                        a.type !== VariableType.INTEGER && !carry.isZero || carry.compareTo(new Fraction(1)) >= 0 || max !== null && amount.equals(max) && !carry.isZero)
                        throw new RangeError(`Saved regeneration state is incompatible with the resource.`);

                    return { amount: a.publish(amount), minimum: a.publish(min), maximum: max === null ? null : a.publish(max), delay, carry };
                },
                set: value => {
                    this._minimum.value = value.minimum;
                    this._maximum.value = value.maximum;
                    this._amount.value = value.amount;
                    this._regenDelay = value.delay;
                    this._regenRemainder = value.carry;
                }
            });
        }

        //#region State transitions

        _validateBounds(min, max) {
            if (max !== null && max.compareTo(min) < 0)
                throw new RangeError(`Resource maximum cannot be below minimum.`);
        }
        _assertWritable() {
            assertOperationMutation();
            if (this._changing || this._amount._isNotifying || this._minimum._isNotifying || this._maximum._isNotifying)
                throw new Error(`Cannot recursively change a resource during its mutation or notification.`);
        }
        _plan(value, min = this._arithmetic.input(this.min), max = this.max === null ? null : this._arithmetic.input(this.max), reason = `set`, delayRegeneration = false) {
            const a = this._arithmetic;
            this._validateBounds(min, max);
            value = clampResourceAmount(value, min, max);
            const before = this.amount;
            const previousMinimum = this.min;
            const previousMaximum = this.max;
            const amount = a.publish(value);
            const minimum = a.publish(min);
            const maximum = max === null ? null : a.publish(max);
            const changed = !a.input(before).equals(a.input(amount));
            const boundsChanged = !a.input(previousMinimum).equals(min) ||
                (previousMaximum === null ? maximum !== null : maximum === null || !a.input(previousMaximum).equals(max));
            const receipt = Object.freeze({ resource: this, reason, before, amount, previousMinimum, previousMaximum, minimum, maximum, changed, boundsChanged });
            return { resource: this, receipt, delayRegeneration };
        }
        _write(plan) {
            const { amount, minimum, maximum, changed, boundsChanged } = plan.receipt;
            if (boundsChanged) {
                this._minimum.value = minimum;
                this._maximum.value = maximum;
            }

            if (changed) {
                this._amount.value = amount;
                if (plan.delayRegeneration && this._regeneration !== null) {
                    this._regenDelay = this._regeneration.delay;
                    this._regenRemainder = operationZeroTime;
                }
            }

            if (maximum !== null && this._arithmetic.input(amount).equals(this._arithmetic.input(maximum)))
                this._regenRemainder = operationZeroTime;
        }
        _emit(plan) {
            const r = plan.receipt;
            if (!r.changed && !r.boundsChanged)
                return;

            const a = this._arithmetic;
            const wasEmpty = a.input(r.before).equals(a.input(r.previousMinimum));
            const wasFull = r.previousMaximum !== null && a.input(r.before).equals(a.input(r.previousMaximum));
            const callbacks = [() => this.onChanged.call(r)];
            if (!wasEmpty && a.input(r.amount).equals(a.input(r.minimum)))
                callbacks.push(() => this.onEmpty.call(r));

            if (!wasFull && r.maximum !== null && a.input(r.amount).equals(a.input(r.maximum)))
                callbacks.push(() => this.onFull.call(r));

            runOperationCallbacks(callbacks, `Resource callbacks failed.`);
        }
        _commit(plan, emitEvents = true) {
            this._assertWritable();
            if (currentStateTransaction === null)
                return transaction(() => this._commit(plan, emitEvents), { record: false }).result;
            this._changing = true;
            try {
                return batch(() => {
                    this._write(plan);
                    if (emitEvents)
                        this._emit(plan);

                    return plan.receipt;
                });
            }
            finally {
                this._changing = false;
            }
        }
        setAmount(value, { clamp = false, emitEvents = true } = {}) {
            this._assertWritable();
            const a = this._arithmetic;
            const amount = resourceAmount(a, value);
            const plan = this._plan(amount);
            if (!clamp && !a.input(plan.receipt.amount).equals(amount))
                throw new RangeError(`Resource amount is outside its bounds.`);

            return this._commit(plan, emitEvents);
        }
        gain(value, { emitEvents = true } = {}) {
            this._assertWritable();
            const a = this._arithmetic;
            return this._commit(this._plan(a.input(this.amount).add(resourceAmount(a, value, true)), undefined, undefined, `gain`), emitEvents);
        }
        lose(value, { emitEvents = true } = {}) {
            this._assertWritable();
            const a = this._arithmetic;
            return this._commit(this._plan(a.input(this.amount).subtract(resourceAmount(a, value, true)), undefined, undefined, `lose`, true), emitEvents);
        }
        canSpend(value) {
            const a = this._arithmetic;
            const cost = resourceAmount(a, value, true);
            return this._spendPlan(cost) !== null;
        }
        trySpend(value, { emitEvents = true } = {}) {
            this._assertWritable();
            const plan = this._spendPlan(resourceAmount(this._arithmetic, value, true));
            if (plan === null)
                return null;

            return this._commit(plan, emitEvents);
        }
        _spendPlan(cost) {
            const a = this._arithmetic;
            const before = a.input(this.amount);
            const after = before.subtract(cost);
            if (after.compareTo(a.input(this.min)) < 0)
                return null;

            const plan = this._plan(after, undefined, undefined, `spend`, true);
            if (!cost.isZero && a.input(plan.receipt.amount).compareTo(before) >= 0)
                return null;

            return plan;
        }
        reset({ emitEvents = true } = {}) {
            this._assertWritable();
            if (currentStateTransaction === null)
                return transaction(() => this.reset({ emitEvents }), { record: false }).result;
            const plan = this._plan(this._arithmetic.input(this._initial), undefined, undefined, `reset`);
            return batch(() => {
                this._regenDelay = operationZeroTime;
                this._regenRemainder = operationZeroTime;
                return this._commit(plan, emitEvents);
            });
        }

        //#endregion State transitions

        //#region Bounds and regeneration

        setBounds(minimum, maximum, { policy = this.boundsPolicy, emitEvents = true } = {}) {
            this._assertWritable();
            if (![`clamp`, `preserveRatio`, `preserveMissing`].includes(policy))
                throw new TypeError(`Unknown resource bounds policy.`);

            const a = this._arithmetic;
            const min = resourceAmount(a, minimum);
            const max = maximum === null ? null : resourceAmount(a, maximum);
            this._validateBounds(min, max);
            let next = a.input(this.amount);
            if (policy !== `clamp`) {
                if (max === null || this.max === null)
                    throw new RangeError(`Ratio and missing-amount policies require finite bounds.`);

                const oldMax = a.input(this.max);
                const oldMin = a.input(this.min);
                if (policy === `preserveMissing`) {
                    next = max.subtract(oldMax.subtract(next));
                }
                else {
                    const oldWidth = oldMax.subtract(oldMin);
                    next = oldWidth.isZero ? max : min.add(next.subtract(oldMin).divide(oldWidth).multiply(max.subtract(min)));
                    if (a.type === VariableType.INTEGER)
                        next = roundResourceInteger(next, this.rounding);
                }
            }

            return this._commit(this._plan(next, min, max, `bounds`), emitEvents);
        }
        setMaximum(maximum, options) {
            return this.setBounds(this.min, maximum, options);
        }
        setMinimum(minimum, options) {
            return this.setBounds(minimum, this.max, options);
        }
        _createRegeneration(config) {
            if (config === null)
                return null;

            if (typeof config !== `object` || !Object.hasOwn(config, `rate`))
                throw new TypeError(`Regeneration requires a rate per elapsed unit.`);

            const a = this._arithmetic;
            const rate = a.type === VariableType.INTEGER ? FractionBase.from(config.rate) : a.input(config.rate);
            if (rate.compareTo(a.zero) < 0)
                throw new RangeError(`Regeneration rate cannot be negative.`);

            return Object.freeze({ rate: protectCalculatedValue(rate), delay: operationTime(config.delay ?? 0) });
        }
        advance(elapsed, { emitEvents = true } = {}) {
            this._assertWritable();
            if (currentStateTransaction === null)
                return transaction(() => this.advance(elapsed, { emitEvents }), { record: false }).result;
            let time = operationTime(elapsed);
            if (this._regeneration === null || time.isZero)
                return null;

            const a = this._arithmetic;
            const regen = this._regeneration;
            const delayed = minOperationTime(time, this._regenDelay);
            time = time.subtract(delayed);
            const delay = this._regenDelay.subtract(delayed);
            if (time.isZero) {
                this._regenDelay = delay;
                return null;
            }

            if (this.max !== null && a.input(this.amount).equals(a.input(this.max))) {
                return batch(() => {
                    this._regenDelay = delay;
                    this._regenRemainder = operationZeroTime;
                    return null;
                });
            }

            let earned = regen.rate.multiply(a.exact ? time : BigNumber.from(time.toNumber()));
            let remainder = operationZeroTime;
            if (a.type === VariableType.INTEGER) {
                earned = earned.add(this._regenRemainder);
                const whole = roundResourceInteger(earned, `floor`);
                remainder = earned.subtract(whole);
                earned = whole;
            }

            const plan = this._plan(a.input(this.amount).add(earned), undefined, undefined, `regeneration`);
            return batch(() => {
                this._regenDelay = delay;
                this._regenRemainder = remainder;
                return this._commit(plan, emitEvents);
            });
        }

        //#endregion Bounds and regeneration
    };

    //Commit preflighted costs as a group. No effect or resource event sees a
    //half-paid set of costs. Callback failures do not roll back committed state.
    const commitResourcePlans = (plans, afterWrite = null) => {
        if (currentStateTransaction === null)
            return transaction(() => commitResourcePlans(plans, afterWrite), { record: false }).result;
        for (const plan of plans) {
            plan.resource._assertWritable();
        }

        for (const plan of plans) {
            plan.resource._changing = true;
        }

        try {
            return batch(() => {
                for (const plan of plans) {
                    plan.resource._write(plan);
                }

                if (afterWrite !== null)
                    afterWrite();

                runOperationCallbacks(plans.map(plan => () => plan.resource._emit(plan)), `Resource cost callbacks failed.`);
            });
        }
        finally {
            for (const plan of plans) {
                plan.resource._changing = false;
            }
        }
    };


    let Requirement = class Requirement {
        constructor(name, predicate, { reason = name } = {}) {
            if (typeof name !== `string` || name.trim() === `` || typeof reason !== `string`)
                throw new TypeError(`Requirements need a name and failure reason.`);

            requireOperationFunction(predicate, `Requirement predicate`);
            Object.defineProperties(this, {
                name: { value: name, enumerable: true },
                reason: { value: reason, enumerable: true },
                _predicate: { value: predicate }
            });
        }

        _test(context) {
            return normalizeVariableValue(VariableType.BOOLEAN, operationResult(this._predicate(context)));
        }
        test(context) {
            return readOperationCalculation(() => this._test(context), VariableType.BOOLEAN);
        }
        check(context) {
            const allowed = this.test(context);
            return Object.freeze({ allowed, reason: allowed ? null : this.reason });
        }
        toVariable(name, context = () => undefined) {
            requireOperationFunction(context, `Context provider`);
            return new BooleanDependentVariable(name, () => this._test(context()));
        }

        static all(name, requirements, options) {
            const list = requireRequirements(requirements);
            return new Requirement(name, context => list.every(requirement => requirement._test(context)), options);
        }
        static any(name, requirements, options) {
            const list = requireRequirements(requirements);
            return new Requirement(name, context => list.some(requirement => requirement._test(context)), options);
        }
        static not(name, requirement, options) {
            if (!(requirement instanceof Requirement))
                throw new TypeError(`Expected a Requirement.`);

            return new Requirement(name, context => !requirement._test(context), options);
        }
    };

    const requireRequirements = requirements => {
        if (!Array.isArray(requirements) || requirements.some(requirement => !(requirement instanceof Requirement)))
            throw new TypeError(`Expected an array of Requirements.`);

        return Object.freeze([...requirements]);
    };

    const failedRequirements = (requirements, context) => Object.freeze(requirements.filter(requirement => !requirement._test(context)).map(requirement => requirement.reason));

    //An effect is an executable change, not a persistent numeric contribution.
    //It may be reused by an ability, a status, or an ordinary application command.
    let Effect = class Effect {
        constructor(name, execute) {
            if (typeof name !== `string` || name.trim() === ``)
                throw new TypeError(`Effects need a name.`);

            requireOperationFunction(execute, `Effect implementation`);
            Object.defineProperties(this, {
                name: { value: name, enumerable: true },
                _execute: { value: execute }
            });
        }

        execute(context, occurrence = undefined) {
            assertOperationMutation();
            return batch(() => operationResult(this._execute(context, occurrence)));
        }
        static sequence(name, effects) {
            const list = requireEffects(effects);
            return new Effect(name, (context, occurrence) => executeEffects(list, context, occurrence));
        }
        static conditional(name, requirement, effect) {
            if (!(requirement instanceof Requirement) || !(effect instanceof Effect))
                throw new TypeError(`A conditional effect needs a Requirement and Effect.`);

            return new Effect(name, (context, occurrence) => requirement.test(context) ? effect.execute(context, occurrence) : undefined);
        }
    };

    const requireEffects = effects => {
        if (!Array.isArray(effects) || effects.some(effect => !(effect instanceof Effect)))
            throw new TypeError(`Expected an array of Effects.`);

        return Object.freeze([...effects]);
    };

    const executeEffects = (effects, context, occurrence) => {
        const results = [];
        for (const effect of effects) {
            results.push(effect.execute(context, occurrence));
        }

        return Object.freeze(results);
    };

    //Construct ordinary subclasses, then finalize once their field initializers and
    //constructor have finished. Discover fields without invoking arbitrary getters.
    const reactiveObjectStates = new WeakMap();
    const reactiveObjectOwners = new WeakMap();
    let ReactiveObject = class ReactiveObject {
        constructor(id) {
            Object.defineProperty(this, "id", { value: requireSnapshotId(id), enumerable: true });
            const scope = new Scope();
            Object.defineProperty(this, "scope", { value: scope });
            reactiveObjectStates.set(this, { scope, group: null, ownGroup: false, bindings: new Map(), finalized: false, disposed: false });
        }
        get isDisposed() { return reactiveObjectStates.get(this).disposed; }
        get snapshotGroup() { return reactiveObjectStates.get(this).group; }
        get reactiveFields() {
            const fields = Object.create(null);
            for (const [name, descriptor] of Object.entries(Object.getOwnPropertyDescriptors(this))) {
                if (!Object.hasOwn(descriptor, "value"))
                    continue;
                const value = descriptor.value;
                if (value instanceof VariableBase || value instanceof ReactiveCollectionBase || typeof value?.createSnapshotHelper === "function")
                    fields[name] = value;
            }
            return Object.freeze(fields);
        }
        static create(...args) {
            const object = new this(...args);
            return object.finalizeReactive();
        }
        finalizeReactive({ manager = null, group = null, groupId = this.id, fields = this.constructor.snapshotFields ?? {} } = {}) {
            assertOperationMutation();
            assertOutsideStateTransaction("Reactive object registration");
            const state = reactiveObjectStates.get(this);
            if (state.disposed || state.finalized)
                throw new Error("Reactive object is already finalized or disposed.");
            if (manager !== null && group !== null)
                throw new Error("Specify a snapshot manager or group, not both.");
            if (manager !== null && !(manager instanceof SnapshotManager))
                throw new TypeError("Expected a SnapshotManager.");
            if (group !== null && !(group instanceof SnapshotGroup))
                throw new TypeError("Expected a SnapshotGroup.");

            //Persistence is opt-in with stable field IDs independent of JS names.
            const discovered = this.reactiveFields;
            const entries = Object.entries(fields);
            const ids = new Set();
            for (const [field, id] of entries) {
                requireSnapshotId(id);
                if (ids.has(id) || !Object.hasOwn(discovered, field) || discovered[field] instanceof DependentVariable)
                    throw new Error("Invalid or duplicate persisted field: " + field);
                ids.add(id);
            }
            if (entries.length && group === null && manager === null)
                throw new Error("Persisted fields require a snapshot group.");
            state.group = manager === null ? group : manager.createGroup(groupId);
            state.ownGroup = manager !== null;
            try {
                for (const [field, id] of entries)
                    this.trackField(field, id);
                state.finalized = true;
                return this;
            }
            catch (error) {
                this._detachSnapshotFields();
                throw error;
            }
        }
        trackField(field, id = field) {
            assertOperationMutation();
            assertOutsideStateTransaction("Reactive object registration");
            const state = reactiveObjectStates.get(this);
            if (state.disposed || state.group === null || state.bindings.has(id))
                throw new Error("Cannot register this snapshot field.");
            const value = this.reactiveFields[field];
            if (value === undefined || value instanceof DependentVariable)
                throw new Error("Expected a stored reactive field: " + field);
            const helper = state.group.track(id, value);
            state.bindings.set(id, helper);
            return helper;
        }
        untrackField(id) {
            assertOperationMutation();
            assertOutsideStateTransaction("Reactive object registration");
            const state = reactiveObjectStates.get(this);
            if (!state.bindings.has(id))
                return false;
            const removed = state.group.remove(id);
            state.bindings.delete(id);
            return removed;
        }
        own(item) {
            if (item instanceof ReactiveObject) {
                if (item.isDisposed || reactiveObjectOwners.has(item))
                    throw new Error("Reactive object already owned or disposed.");
                for (let ancestor = this; ancestor !== undefined; ancestor = reactiveObjectOwners.get(ancestor)) {
                    if (ancestor === item)
                        throw new Error("Reactive object ownership cycle.");
                }
                this.scope.add(() => {
                    reactiveObjectOwners.delete(item);
                    item.dispose();
                });
                reactiveObjectOwners.set(item, this);
                return item;
            }
            return this.scope.add(item);
        }
        _detachSnapshotFields() {
            const state = reactiveObjectStates.get(this);
            const group = state.group;
            if (group !== null && !group.isDisposed) {
                if (state.ownGroup)
                    group.manager.removeGroup(group.id);
                else {
                    for (const id of state.bindings.keys())
                        group.remove(id);
                }
            }
            state.bindings.clear();
            state.group = null;
            state.ownGroup = false;
        }
        dispose() {
            assertOperationMutation();
            assertOutsideStateTransaction("Reactive object disposal");
            const state = reactiveObjectStates.get(this);
            if (state.disposed)
                return;
            state.disposed = true;
            reactiveObjectOwners.delete(this);
            const errors = [];
            try { this.scope.dispose(); } catch (error) { errors.push(error); }
            try { this._detachSnapshotFields(); } catch (error) { errors.push(error); }
            throwActionErrors(errors, "Reactive object disposal failed.");
        }
    };


    const modifierTypes = [VariableType.NUMBER, VariableType.FRACTION, VariableType.BIG_NUMBER];
    const modifierMath = type => {
        if (!modifierTypes.includes(type))
            throw new TypeError("Modifier arithmetic requires Number, Fraction or BigNumber.");
        const numeric = type === VariableType.NUMBER;
        const from = value => protectCalculatedValue(normalizeVariableValue(type, value));
        return {
            from,
            zero: from(0),
            one: from(1),
            add: numeric ? (a,b) => from(a+b) : (a,b) => from(a.add(b)),
            multiply: numeric ? (a,b) => from(a*b) : (a,b) => from(a.multiply(b)),
            equal: numeric ? Object.is : (a,b) => a.equals(b)
        };
    };

    //Additive is the sum of percentage bonuses expressed as fractions of one:
    //0.2 means +20%, not x0.2. Multiplicative is an actual factor.
    let StatModifier = class StatModifier {
        constructor({ type = VariableType.NUMBER, base = 0, additive = 0, multiplicative = 1, flat = 0 } = {}) {
            const math = modifierMath(type);
            Object.defineProperties(this, {
                type: { value: type, enumerable: true },
                base: { value: math.from(base), enumerable: true },
                additive: { value: math.from(additive), enumerable: true },
                multiplicative: { value: math.from(multiplicative), enumerable: true },
                flat: { value: math.from(flat), enumerable: true }
            });
            Object.freeze(this);
        }
        combine(other) {
            if (!(other instanceof StatModifier) || other.type !== this.type)
                throw new TypeError("Modifiers must have matching numeric types.");
            const m = modifierMath(this.type);
            return new StatModifier({
                type: this.type,
                base: m.add(this.base, other.base),
                additive: m.add(this.additive, other.additive),
                multiplicative: m.multiply(this.multiplicative, other.multiplicative),
                flat: m.add(this.flat, other.flat)
            });
        }
        applyTo(value) {
            const m = modifierMath(this.type);
            return m.add(m.multiply(m.multiply(m.add(m.from(value), this.base), m.add(m.one, this.additive)), this.multiplicative), this.flat);
        }
        get isIdentity() {
            const m = modifierMath(this.type);
            return m.equal(this.base,m.zero) && m.equal(this.additive,m.zero) && m.equal(this.multiplicative,m.one) && m.equal(this.flat,m.zero);
        }
        equals(other) {
            if (!(other instanceof StatModifier) || other.type !== this.type)
                return false;
            const m = modifierMath(this.type);
            return m.equal(this.base,other.base) && m.equal(this.additive,other.additive) && m.equal(this.multiplicative,other.multiplicative) && m.equal(this.flat,other.flat);
        }
    };

    const modifierValue = (source, context) => source instanceof VariableBase ? source.value : typeof source === "function" ? operationResult(source(context)) : source;
    const modifierSpec = (source, type, context) => {
        const resolved = modifierValue(source, context);
        if (resolved instanceof StatModifier) {
            if (resolved.type !== type)
                throw new TypeError("Modifier contribution has the wrong numeric type.");
            return resolved;
        }
        if (!resolved || typeof resolved !== "object")
            throw new TypeError("Expected a StatModifier or four-component specification.");
        const options = { type };
        for (const key of ["base","additive","multiplicative","flat"]) {
            if (Object.hasOwn(resolved,key))
                options[key] = modifierValue(resolved[key], context);
        }
        return new StatModifier(options);
    };

    let ModifierCollection = class ModifierCollection {
        constructor(name, { type = VariableType.NUMBER, context = () => undefined } = {}) {
            modifierMath(type);
            requireOperationFunction(context, "Modifier context");
            this.name = name;
            Object.defineProperty(this, "type", { value: type });
            this._items = new ReactiveMap(name + ".modifiers", [], {keyType:VariableType.STRING});
            this.total = new DependentVariable(name + ".total", () => this._calculate(context(), false).total,
                { type: VariableType.reference(StatModifier) });
        }
        get size() { return this._items.size; }
        register(id, source, { when = null, description = "", owner = null } = {}) {
            requireSnapshotId(id);
            if (this._items.has(id))
                throw new Error("Duplicate modifier contribution: " + id);
            if (when !== null && !(when instanceof Requirement) && !(when instanceof VariableBase))
                requireOperationFunction(when, "Modifier condition");
            //Keep source identity, but detach the four-field specification from
            //later caller mutation. Reactive strength fields are still live.
            if (source && typeof source === "object" && !(source instanceof StatModifier) && !(source instanceof VariableBase))
                source = Object.freeze({ ...source });
            const entry = Object.freeze({ id, source, when, description, owner });
            this._items.set(id, entry);
            const dispose = () => this._items.get(id) === entry && this._items.delete(id);
            dispose.dispose = dispose;
            return dispose;
        }
        remove(id) { return this._items.delete(id); }
        _calculate(context, explain) {
            const math = modifierMath(this.type);
            let base = math.zero, additive = math.zero, multiplicative = math.one, flat = math.zero;
            const rows = explain ? [] : null;
            for (const entry of this._items.values()) {
                const active = entry.when === null || (entry.when instanceof Requirement ? entry.when.test(context) : modifierValue(entry.when,context));
                if (typeof active !== "boolean")
                    throw new TypeError("Modifier conditions must return a boolean.");
                if (!active)
                    continue;
                const mod = modifierSpec(entry.source,this.type,context);
                if (!mod.isIdentity) {
                    base = math.add(base,mod.base);
                    additive = math.add(additive,mod.additive);
                    multiplicative = math.multiply(multiplicative,mod.multiplicative);
                    flat = math.add(flat,mod.flat);
                }
                if (rows)
                    rows.push(Object.freeze({ id: entry.id, description: entry.description, owner: entry.owner, modifier: mod }));
            }
            return Object.freeze({ total: new StatModifier({type:this.type,base,additive,multiplicative,flat}), contributions: rows && Object.freeze(rows) });
        }
        calculate(context, { explain = false } = {}) {
            return readOperationCalculation(() => this._calculate(context,explain), VariableType.RECORD);
        }
        applyTo(value, context) { return this.calculate(context).total.applyTo(value); }
    };

    let ModifiedVariable = class ModifiedVariable extends DependentVariable {
        constructor(name, base, modifiers, { type = modifiers?.type, finalize = value => value } = {}) {
            if (!(modifiers instanceof ModifierCollection))
                throw new TypeError("Expected a ModifierCollection.");
            requireOperationFunction(finalize, "Modifier result conversion");
            super(name, () => operationResult(finalize(modifiers.total.value.applyTo(modifierValue(base)))), {type});
            Object.defineProperties(this, {
                base: {value:base},
                modifiers: {value:modifiers}
            });
        }
    };


    //Stable dependency ordering shared by hooks and extension manifests.
    const orderDependencies = (entries, compare) => {
        const byId = new Map(entries.map(entry => [entry.id,entry]));
        const incoming = new Map(entries.map(entry => [entry.id,0]));
        const outgoing = new Map(entries.map(entry => [entry.id,new Set()]));
        const connect = (from,to) => {
            if (!byId.has(from) || !byId.has(to) || outgoing.get(from).has(to))
                return;
            outgoing.get(from).add(to);
            incoming.set(to,incoming.get(to)+1);
        };
        for (const entry of entries) {
            for (const after of entry.after ?? []) connect(after,entry.id);
            for (const before of entry.before ?? []) connect(entry.id,before);
        }
        const ready = entries.filter(entry=>incoming.get(entry.id)===0).sort(compare);
        const result=[];
        while (ready.length) {
            const entry=ready.shift();
            result.push(entry);
            for (const id of outgoing.get(entry.id)) {
                incoming.set(id,incoming.get(id)-1);
                if (incoming.get(id)===0) {
                    ready.push(byId.get(id));
                    ready.sort(compare);
                }
            }
        }
        if (result.length!==entries.length)
            throw new Error("Dependency ordering contains a cycle: "+entries.filter(e=>incoming.get(e.id)>0).map(e=>e.id).join(", "));
        return result;
    };
    const hookIDs = values => {
        if (!Array.isArray(values))
            throw new TypeError("Hook ordering references must be an array.");
        return Object.freeze([...new Set(values.map(requireSnapshotId))]);
    };

    let OrderedHooks = class OrderedHooks {
        constructor(name) {
            this.name = name;
            this._entries = new Map();
            this._ordered = Object.freeze([]);
            this._revision = new IntegerVariable(name+".revision",0);
        }
        register(id, callback, {priority=0,before=[],after=[],owner=null}={}) {
            assertOperationMutation();
            assertOutsideStateTransaction("Hook registration");
            requireSnapshotId(id);
            requireOperationFunction(callback,"Hook callback");
            if (!Number.isSafeInteger(priority) || this._entries.has(id))
                throw new Error("Invalid priority or duplicate hook: "+id);
            const entry=Object.freeze({id,callback,priority,before:hookIDs(before),after:hookIDs(after),owner});
            const proposed=[...this._entries.values(),entry];
            this._setOrder(proposed);
            const dispose=()=> {
                if (this._entries.get(id)!==entry)
                    return false;
                this.remove(id);
                return true;
            };
            dispose.dispose=dispose;
            return dispose;
        }
        _setOrder(entries) {
            const ordered=Object.freeze(orderDependencies(entries,(a,b)=>b.priority-a.priority || (a.id<b.id?-1:a.id>b.id?1:0)));
            this._entries=new Map(entries.map(e=>[e.id,e]));
            this._ordered=ordered;
            this._revision.value=this._revision.value===Number.MAX_SAFE_INTEGER?0:this._revision.value+1;
        }
        remove(id) {
            assertOperationMutation();
            assertOutsideStateTransaction("Hook registration");
            if (!this._entries.has(id))
                return false;
            this._setOrder([...this._entries.values()].filter(e=>e.id!==id));
            return true;
        }
        entries() {
            this._revision.value;
            return this._ordered;
        }
        //The caller decides the meaning of values and any prevention or replacement.
        reduce(value, context) {
            for (const entry of this.entries())
                value=operationResult(entry.callback(value,context));
            return value;
        }
        call(context) {
            for (const entry of this.entries())
                operationResult(entry.callback(context));
        }
    };

    let Command = class Command {
        constructor(name, {requirements=[], targets=null, prepare=(context,input)=>input, execute, preview=null, validate=null, maxDepth=32}={}) {
            requireSnapshotId(name);
            requireOperationFunction(prepare,"Command preparation");
            requireOperationFunction(execute,"Command execution");
            for (const fn of [targets,preview,validate]) {
                if (fn!==null) requireOperationFunction(fn,"Command callback");
            }
            if (!Number.isSafeInteger(maxDepth) || maxDepth<1)
                throw new TypeError("Command depth limit must be a positive integer.");
            this.name=name;
            this._requirements=requireRequirements(requirements);
            this._targets=targets;
            this._prepare=prepare;
            this._execute=execute;
            this._preview=preview;
            this._validate=validate;
            this._maxDepth=maxDepth;
            this._depth=0;
            this.before=new OrderedHooks(name+".before");
            this.modify=new OrderedHooks(name+".modify");
            this.consequences=new OrderedHooks(name+".consequences");
            this.completed=new Actions.Event(name+" completed");
        }
        _inspect(context,input,includePreview) {
            const reasons=failedRequirements(this._requirements,context).slice();
            const targets=this._targets===null?null:Object.freeze([...operationResult(this._targets(context))]);
            if (this._validate!==null) {
                const reason=operationResult(this._validate(context,input,targets));
                if (reason!==null && reason!==true && reason!==undefined) {
                    if (reason!==false && typeof reason!=="string")
                        throw new TypeError("Validation must return a reason, false, or a successful result.");
                    reasons.push(reason===false?"Invalid command input.":reason);
                }
            }
            //Admission hooks receive the current reasons and return a reason array.
            let checked=this.before.reduce(Object.freeze(reasons),Object.freeze({context,input,targets}));
            if (!Array.isArray(checked) || checked.some(r=>typeof r!=="string"))
                throw new TypeError("Admission hooks must return an array of reasons.");
            checked=Object.freeze([...checked]);
            if (checked.length)
                return Object.freeze({allowed:false,reasons:checked,targets,plan:null,preview:null});
            const plan=this.modify.reduce(operationResult(this._prepare(context,input)),Object.freeze({context,input,targets}));
            const preview=includePreview && this._preview!==null?operationResult(this._preview(plan,context,input)):null;
            return Object.freeze({allowed:true,reasons:checked,targets,plan,preview});
        }
        inspect(context,input) {
            return readOperationCalculation(()=>this._inspect(context,input,true),VariableType.RECORD);
        }
        availability(name,context,input=()=>undefined) {
            requireOperationFunction(context,"Command context");
            requireOperationFunction(input,"Command input");
            return new DependentVariable(name,()=>this.inspect(context(),input()),{type:VariableType.RECORD});
        }
        execute(context,input) {
            assertOperationMutation();
            if (this._depth>=this._maxDepth)
                throw new Error("Command trigger recursion limit: "+this.name);
            this._depth++;
            try {
                return transaction(()=>{
                    //Preview is never authority: all requirements, targeting, and
                    //modifications are recalculated in the actual transaction.
                    const admission=readOperationCalculation(()=>this._inspect(context,input,false),VariableType.RECORD);
                    if (!admission.allowed)
                        return Object.freeze({allowed:false,reasons:admission.reasons});
                    const result=operationResult(this._execute(admission.plan,context,input));
                    const occurrence=Object.freeze({command:this,context,input,plan:admission.plan,result});
                    this.consequences.call(occurrence);
                    this.completed.call(occurrence);
                    return Object.freeze({allowed:true,result});
                });
            }
            finally { this._depth--; }
        }
    };


    const emptyAssetState=(placeholder,status="idle",error=null)=>({status,url:placeholder,width:null,height:null,mediaType:null,error});
    const assetDescription=value=>{
        if (typeof value==="string")
            return {url:value,width:null,height:null,mediaType:null,owned:false};
        if (typeof Blob!=="undefined" && value instanceof Blob)
            return {url:URL.createObjectURL(value),width:null,height:null,mediaType:value.type||null,owned:true};
        if (!value || typeof value!=="object")
            throw new TypeError("Asset loaders must return a URL, Blob or asset description.");
        if (value.blob!==undefined) {
            const result=assetDescription(value.blob);
            return {...result,width:value.width??null,height:value.height??null};
        }
        if (typeof value.url!=="string" || !value.url)
            throw new TypeError("Asset description needs a URL.");
        return {url:value.url,width:value.width??null,height:value.height??null,mediaType:value.mediaType??null,owned:false};
    };

    let AssetManager = class AssetManager {
        constructor({work=new WorkManager(),placeholder=null}={}) {
            this.work=work;
            this.placeholder=placeholder;
            this._entries=new ReactiveMap("Assets");
            this._disposed=false;
        }
        register(id,source,{placeholder=this.placeholder,metadata={}}={}) {
            requireSnapshotId(id);
            if (this._disposed || this._entries.has(id))
                throw new Error("Cannot register asset: "+id);
            const state=new ValueVariable("AssetState",{...emptyAssetState(placeholder)},{type:VariableType.RECORD});
            const entry={id,source,placeholder,metadata:ownSnapshotValue(metadata),state,ownedURL:null,generation:0};
            this._entries.set(id,entry);
            if (typeof source==="string") {
                const desc=assetDescription(source);
                state.value={status:"ready",url:desc.url,width:null,height:null,mediaType:null,error:null};
            }
            return this.get(id);
        }
        get(id) {
            const entry=this._entries.get(id);
            if (!entry) return undefined;
            return Object.freeze({id:entry.id,metadata:entry.metadata,state:entry.state});
        }
        _entry(id) {
            const entry=this._entries.get(id);
            if (!entry || this._disposed) throw new Error("Unknown asset: "+id);
            return entry;
        }
        _release(entry) {
            if (entry.ownedURL!==null) {
                URL.revokeObjectURL(entry.ownedURL);
                entry.ownedURL=null;
            }
        }
        replace(id,source) {
            const entry=this._entry(id);
            entry.generation++;
            //Release any old async result's authority before cancelling it.
            entry.job?.cancel();
            entry.job=null;
            this._release(entry);
            entry.source=source;
            entry.state.value=typeof source==="string"?{status:"ready",url:source,width:null,height:null,mediaType:null,error:null}:emptyAssetState(entry.placeholder);
        }
        load(id,{priority=0,interactive=false,retry=false}={}) {
            const entry=this._entry(id);
            if (entry.state.value.status==="ready" && !retry)
                return Promise.resolve(entry.state.value);
            if (entry.job && ["queued","running","pending"].includes(entry.job.status)) {
                entry.job.promote(priority,{interactive});
                return entry.job.promise;
            }
            const generation=++entry.generation;
            entry.state.value=emptyAssetState(entry.placeholder,"loading");
            const work=this.work.start("asset/"+id,async job=>{
                let desc;
                try {
                    const value=typeof entry.source==="function"?await entry.source({signal:job.signal,reportProgress:job.reportProgress,id,metadata:entry.metadata}):entry.source;
                    if (generation!==entry.generation || !job.isCurrent)
                        return entry.state.value;
                    desc=assetDescription(value);
                    job.commit(()=>{
                        if (generation!==entry.generation)
                            return;
                        this._release(entry);
                        entry.ownedURL=desc.owned?desc.url:null;
                        entry.state.value={status:"ready",url:desc.url,width:desc.width,height:desc.height,mediaType:desc.mediaType,error:null};
                        desc=null;
                    });
                    return entry.state.value;
                }
                catch(error) {
                    if (generation===entry.generation && job.isCurrent)
                        entry.state.value=emptyAssetState(entry.placeholder,"failed",String(error?.message??error));
                    throw error;
                }
                finally {
                    if (desc?.owned)
                        URL.revokeObjectURL(desc.url);
                }
            },{replace:retry,priority,interactive});
            entry.job=work;
            //An old cancelled job may settle after replacement; never clear the new one.
            work.promise.then(()=>{if(entry.job===work)entry.job=null;},()=>{if(entry.job===work)entry.job=null;});
            return work.promise;
        }
        remove(id) {
            const entry=this._entry(id);
            entry.generation++;
            entry.job?.cancel();
            this._release(entry);
            this._entries.delete(id);
        }
        dispose() {
            if (this._disposed) return;
            for (const id of [...this._entries.keys()])
                this.remove(id);
            this._disposed=true;
        }
    };


    //Executable mods are trusted JavaScript. This is compatibility/lifecycle
    //management, not a permission system or sandbox.
    const modTrustNotice="Mods can run unrestricted JavaScript in this application. Only install mods you trust.";
    const modVersionPattern=/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
    const modVersionParts=version=>{
        if(typeof version!=="string" || !modVersionPattern.test(version))
            throw new TypeError("Expected an X.Y.Z version: "+version);
        return version.split(".").map(BigInt);
    };
    const compareModVersions=(left,right)=>{
        const a=modVersionParts(left),b=modVersionParts(right);
        for(let i=0;i<3;i++) if(a[i]!==b[i])return a[i]>b[i]?1:-1;
        return 0;
    };
    const modVersionMatches=(version,range)=>{
        modVersionParts(version);
        if(range==="*")return true;
        if(typeof range!=="string"||!range.trim())throw new TypeError("Invalid mod version range.");
        return range.trim().split(/\s+/).every(term=>{
            const match=/^(>=|<=|>|<|=|\^|~)?(.+)$/.exec(term);
            const op=match[1]??"=",bound=match[2],cmp=compareModVersions(version,bound);
            if(op==="=")return cmp===0;
            if(op===">")return cmp>0;
            if(op===">=")return cmp>=0;
            if(op==="<")return cmp<0;
            if(op==="<=")return cmp<=0;
            const a=modVersionParts(version),b=modVersionParts(bound);
            if(op==="~")return cmp>=0&&a[0]===b[0]&&a[1]===b[1];
            return cmp>=0 && (b[0]!==0n?a[0]===b[0]:b[1]!==0n?a[0]===0n&&a[1]===b[1]:a[0]===0n&&a[1]===0n&&a[2]===b[2]);
        });
    };
    const modPath=value=>{
        if(typeof value!=="string" || !value || value.includes("\\") || value.includes(":") || value.split("/").some(part=>part===""||part==="."||part===".."))
            throw new Error("Invalid mod package path: "+value);
        return value;
    };
    const modDependencies=value=>{
        if(value===undefined)return Object.freeze({});
        if(value===null||typeof value!=="object"||Array.isArray(value))throw new TypeError("Dependencies must be an ID-to-version object.");
        const result=Object.create(null);
        for(const [id,range] of Object.entries(value)){
            requireSnapshotId(id);
            modVersionMatches("0.0.0",range);
            result[id]=range;
        }
        return Object.freeze(result);
    };
    let ModManifest=class ModManifest{
        constructor({id,name=id,version,entry="main.js",dependencies,optionalDependencies,requires,before=[],after=[]}={}){
            requireSnapshotId(id);modVersionParts(version);modPath(entry);
            if(!/^[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(id)||typeof name!=="string"||!name.trim()||!entry.endsWith(".js"))
                throw new Error("Invalid mod ID, name or JavaScript entry.");
            Object.assign(this,{id,name,version,entry,dependencies:modDependencies(dependencies),optionalDependencies:modDependencies(optionalDependencies),
                requires:modDependencies(requires),before:hookIDs(before),after:hookIDs(after)});
            Object.freeze(this);
        }
        static matches(version,range){return modVersionMatches(version,range);}
    };

    const prepareModPackage=({manifest,files,provider=null})=>{
        manifest=manifest instanceof ModManifest?manifest:new ModManifest(manifest);
        const normalized=new Map(files instanceof Map?files:Object.entries(files??{}));
        for(const [path,contents] of normalized){
            modPath(path);
            if(typeof contents!=="string" && !(contents instanceof Uint8Array) && !(typeof Blob!=="undefined"&&contents instanceof Blob))
                throw new TypeError("Mod files must be strings, Uint8Arrays or Blobs.");
        }
        if(!normalized.has(manifest.entry))throw new Error("Missing mod entry "+manifest.entry);
        return {manifest:{...manifest},files:normalized,provider,enabled:false};
    };
    let MemoryModStore=class MemoryModStore{
        constructor(){this._records=new Map();this._trusted=false;}
        async getTrust(){return this._trusted;}
        async setTrust(){this._trusted=true;}
        async list(){return [...this._records.values()].map(record=>structuredClone(record));}
        async put(record){this._records.set(record.manifest.id,structuredClone(record));}
        async remove(id){this._records.delete(id);}
    };
    const openModDatabase=(databaseName,indexedDB)=>new Promise((resolve,reject)=>{
        const request=indexedDB.open(databaseName,1);
        request.onupgradeneeded=()=>{request.result.createObjectStore("mods",{keyPath:"manifest.id"});request.result.createObjectStore("settings");};
        request.onsuccess=()=>resolve(request.result);
        request.onerror=()=>reject(request.error);
        request.onblocked=()=>reject(new Error("Mod database upgrade blocked."));
    });
    let IndexedDBModStore=class IndexedDBModStore{
        constructor(name,{indexedDB=globalThis.indexedDB}={}){
            requireSnapshotId(name);
            if(!indexedDB)throw new Error("IndexedDB is unavailable.");
            this._database=openModDatabase(name,indexedDB);
        }
        async _request(store,mode,callback){
            const db=await this._database;
            return new Promise((resolve,reject)=>{
                const tx=db.transaction(store,mode),object=tx.objectStore(store);
                let request;
                try{request=callback(object);}catch(error){tx.abort();reject(error);return;}
                tx.oncomplete=()=>resolve(request.result);
                tx.onabort=tx.onerror=()=>reject(tx.error??request.error??new Error("Mod storage failed."));
            });
        }
        async getTrust(){return (await this._request("settings","readonly",s=>s.get("trusted")))===true;}
        setTrust(){return this._request("settings","readwrite",s=>s.put(true,"trusted"));}
        list(){return this._request("mods","readonly",s=>s.getAll());}
        put(record){return this._request("mods","readwrite",s=>s.put(record));}
        remove(id){return this._request("mods","readwrite",s=>s.delete(id));}
        async close(){(await this._database).close();}
    };

    const orderModPackages=(packages,versions)=>{
        const active=packages.filter(record=>record.enabled).map(record=>({record,manifest:new ModManifest(record.manifest)}));
        const byId=new Map(active.map(entry=>[entry.manifest.id,entry]));
        if(byId.size!==active.length)throw new Error("Duplicate enabled mods.");
        const entries=active.map(({record,manifest})=>{
            for(const [host,range] of Object.entries(manifest.requires)){
                if(!versions[host]||!modVersionMatches(versions[host],range))
                    throw new Error(manifest.id+" requires "+host+" "+range);
            }
            const after=[...manifest.after];
            for(const [id,range] of Object.entries(manifest.dependencies)){
                const dep=byId.get(id);
                if(!dep||!modVersionMatches(dep.manifest.version,range))
                    throw new Error(manifest.id+" requires enabled "+id+" "+range);
                after.push(id);
            }
            for(const [id,range] of Object.entries(manifest.optionalDependencies)){
                const dep=byId.get(id);
                if(dep){
                    if(!modVersionMatches(dep.manifest.version,range))throw new Error(manifest.id+" has incompatible optional dependency "+id);
                    after.push(id);
                }
            }
            return {id:manifest.id,before:manifest.before,after,record,manifest};
        });
        return orderDependencies(entries,(a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
    };
    const modText=async file=>typeof file==="string"?file:typeof Blob!=="undefined"&&file instanceof Blob?await file.text():new TextDecoder("utf-8",{fatal:true}).decode(file);
    let currentModContext=null;
    const executeModScript=async (source,context)=>{
        if(!globalThis.document)throw new Error("A browser or custom mod loader is required.");
        const url=URL.createObjectURL(new Blob([source+"\n//# sourceURL=mod-"+context.manifest.id+".js\n"],{type:"text/javascript"}));
        try{
            await new Promise((resolve,reject)=>{
                const script=document.createElement("script");
                let failure=null;
                const error=event=>{
                    if(event.filename===url||event.filename?.endsWith("mod-"+context.manifest.id+".js"))
                        failure=event.error??new Error(event.message);
                };
                const finish=(errorValue)=>{
                    globalThis.removeEventListener("error",error);
                    script.remove();
                    if(errorValue)reject(errorValue);else resolve();
                };
                globalThis.addEventListener("error",error);
                script.onload=()=>finish(failure);
                script.onerror=()=>finish(new Error("Could not load mod "+context.manifest.id));
                script.src=url;script.async=false;
                document.head.append(script);
            });
        }finally{URL.revokeObjectURL(url);}
    };
    let ModManager=class ModManager{
        constructor({store=new MemoryModStore(),versions={},loader=executeModScript,decodeArchive=null}={}){
            this.store=store;this.versions=Object.freeze({reactionForge:ReactionForge.version,...versions});
            this.loader=loader;this.decodeArchive=decodeArchive;
            this.loaded=new Map();this._started=false;this._loading=false;
            this.installed=new ReactiveMap("InstalledMods");
        }
        static get trustNotice(){return modTrustNotice;}
        static get current(){return currentModContext;}
        async hasAcknowledgedTrust(){return this.store.getTrust();}
        async acknowledgeTrust(){await this.store.setTrust();}
        async refresh(){
            const records=await this.store.list();
            this.installed.replace(records.map(r=>[r.manifest.id,Object.freeze({manifest:new ModManifest(r.manifest),enabled:r.enabled,provider:r.provider})]));
            return records;
        }
        async install(pkg,{enable=false,replace=false}={}){
            if(!await this.hasAcknowledgedTrust())throw new Error(modTrustNotice);
            const record=prepareModPackage(pkg);
            const records=await this.store.list();
            if(records.some(r=>r.manifest.id===record.manifest.id)&&!replace)throw new Error("Mod already installed: "+record.manifest.id);
            record.enabled=enable;
            const next=records.filter(r=>r.manifest.id!==record.manifest.id);
            next.push(record);
            if(enable)orderModPackages(next,this.versions);
            await this.store.put(record);await this.refresh();
            return new ModManifest(record.manifest);
        }
        async installArchive(bytes,options={}){
            if(typeof this.decodeArchive!=="function")throw new Error("No mod archive decoder configured.");
            const files=await this.decodeArchive(bytes);
            const map=files instanceof Map?files:new Map(Object.entries(files));
            if(!map.has("manifest.json"))throw new Error("Mod archive needs manifest.json at its root.");
            const manifest=JSON.parse(await modText(map.get("manifest.json")));
            return this.install({manifest,files:map,provider:options.provider??null},options);
        }
        async installFrom(provider,id,{version,enable=false,replace=false,signal}={}){
            const bytes=await provider.download(id,{version,signal});
            return this.installArchive(bytes,{provider:{name:provider.name,id,version:version??null},enable,replace});
        }
        async setEnabled(id,enabled){
            const records=await this.store.list(),record=records.find(r=>r.manifest.id===id);
            if(!record)throw new Error("Unknown mod: "+id);
            if(typeof enabled!=="boolean")throw new TypeError("enabled must be boolean.");
            if(enabled&&!await this.hasAcknowledgedTrust())throw new Error(modTrustNotice);
            record.enabled=enabled;
            orderModPackages(records,this.versions);
            await this.store.put(record);await this.refresh();
        }
        async remove(id){
            const records=await this.store.list();
            orderModPackages(records.filter(r=>r.manifest.id!==id),this.versions);
            await this.store.remove(id);await this.refresh();
        }
        async loadEnabled(){
            if(this._started||this._loading)throw new Error("Reload the application to change executable mods.");
            const records=await this.refresh(),ordered=orderModPackages(records,this.versions);
            if(ordered.length&&!await this.hasAcknowledgedTrust())throw new Error(modTrustNotice);
            this._started=true;this._loading=true;
            try{
                for(const entry of ordered){
                    const {manifest,record}=entry;
                    const scope=new Scope(),starts=[];
                    const urls=new Map();
                    const context=Object.freeze({
                        manifest,scope,manager:this,
                        onStart:callback=>{requireOperationFunction(callback,"Mod start callback");starts.push(callback);},
                        file:path=>record.files.get(modPath(path)),
                        assetURL:path=>{
                            modPath(path);
                            if(!record.files.has(path))throw new Error("Missing mod asset: "+path);
                            if(!urls.has(path)){
                                const file=record.files.get(path);
                                const url=URL.createObjectURL(file instanceof Blob?file:new Blob([file]));
                                urls.set(path,url);scope.add(()=>URL.revokeObjectURL(url));
                            }
                            return urls.get(path);
                        }
                    });
                    if(currentModContext!==null)throw new Error("Concurrent mod loading is not supported.");
                    try{
                        currentModContext=context;
                        await this.loader(await modText(record.files.get(manifest.entry)),context);
                        this.loaded.set(manifest.id,{context,starts});
                    }catch(error){
                        try{scope.dispose();}catch(cleanup){throw new AggregateError([error,cleanup],"Mod load and cleanup failed.");}
                        throw error;
                    }finally{currentModContext=null;}
                }
                //Every script has had a chance to register its classes and hooks.
                for(const {context,starts} of this.loaded.values()){
                    for(const start of starts)operationResult(start(context));
                }
                return [...this.loaded.keys()];
            }finally{this._loading=false;}
        }
        //Cleanup only managed registrations. Arbitrary JS patches cannot be undone
        //reliably; enabling/disabling/upgrading executable mods takes effect on reload.
        dispose(){
            for(const {context} of [...this.loaded.values()].reverse())context.scope.dispose();
            this.loaded.clear();
        }
    };


    //Official mod.io GET API. No developer secret or player auth token is needed for
    //public browsing/downloads. The host supplies its own game ID and public key.
    let ModIoProvider=class ModIoProvider{
        constructor({gameId,apiKey,fetcher=globalThis.fetch,platform=null}={}){
            if(!Number.isSafeInteger(gameId)||gameId<1||typeof apiKey!=="string"||!apiKey||typeof fetcher!=="function")
                throw new TypeError("mod.io requires gameId, public API key and fetch.");
            this.name="mod.io";this.gameId=gameId;this.apiKey=apiKey;this.fetcher=fetcher;this.platform=platform;
            this.base="https://g-"+gameId+".modapi.io/v1/games/"+gameId;
        }
        async _json(path,query={},signal){
            const url=new URL(this.base+path);
            url.searchParams.set("api_key",this.apiKey);
            for(const [key,value] of Object.entries(query))if(value!==undefined)url.searchParams.set(key,String(value));
            const headers={Accept:"application/json"};
            if(this.platform)headers["X-Modio-Platform"]=this.platform;
            const response=await this.fetcher(url.toString(),{headers,signal});
            if(!response.ok)throw new Error("mod.io API request failed: "+response.status);
            return response.json();
        }
        list({search,offset=0,limit=30,signal}={}){
            return this._json("/mods",{_q:search,_offset:offset,_limit:limit},signal);
        }
        files(id,{version,signal}={}){
            if(!Number.isSafeInteger(id)||id<1)throw new TypeError("Invalid mod.io ID.");
            return this._json("/mods/"+id+"/files",{version,_limit:100},signal);
        }
        async download(id,{version,signal}={}){
            if(!Number.isSafeInteger(id)||id<1)throw new TypeError("Invalid mod.io ID.");
            let file;
            if(version===undefined){
                const mod=await this._json("/mods/"+id,{},signal);
                file=mod.modfile;
            }else{
                const result=await this.files(id,{version,signal});
                file=result.data?.find(item=>item.version===version);
            }
            const url=file?.download?.binary_url;
            if(typeof url!=="string"||new URL(url).protocol!=="https:")throw new Error("Requested mod file is unavailable.");
            //The binary URL is short-lived. Fetch fresh metadata for every download.
            //Do not attach the public API key or any credential to the asset request.
            const response=await this.fetcher(url,{signal});
            if(!response.ok)throw new Error("mod.io download failed: "+response.status);
            const bytes=new Uint8Array(await response.arrayBuffer());
            if(Number.isSafeInteger(file.filesize)&&file.filesize!==bytes.length)throw new Error("Downloaded mod file has an unexpected length.");
            return bytes;
        }
    };


    //#region Numeric contracts

    const requireLevelInteger = (value, name, minimum = 0, maximum = Number.MAX_SAFE_INTEGER) => {
        if (!Number.isSafeInteger(value) || value < minimum || value > maximum)
            throw new RangeError(`${name} must be a safe integer between ${minimum} and ${maximum}.`);

        return value;
    };

    const requireProgress = (arithmetic, value, positive = false) => {
        const amount = arithmetic.input(value);
        if (amount.compareTo(arithmetic.zero) < (positive ? 1 : 0))
            throw new RangeError(positive ? `Each level must have a positive cost.` : `Progress cannot be negative.`);

        return amount;
    };

    const checkedLevelIncrease = (before, after) => {
        if (after.compareTo(before) <= 0)
            throw new RangeError(`Level thresholds must increase strictly at the selected numeric precision.`);

        return after;
    };

    //A cached curve must not capture reactive state which can change behind its
    //threshold cache. Curves accept pure functions over levels and immutable data.
    const levelCurveCalculation = {
        _registerInputVariable() {
            throw new Error(`Level curve functions cannot read reactive variables. Supply immutable curve parameters.`);
        }
    };
    const callLevelCurveFunction = (callback, value) => {
        const previousCalculation = currentCalculation;
        currentCalculation = levelCurveCalculation;
        try {
            return callback(value);
        }
        finally {
            currentCalculation = previousCalculation;
        }
    };

    //#endregion Numeric contracts

    //#region Monotonic searches

    //Find the greatest feasible integer, expanding around the hint before bisecting.
    //All arithmetic on level indexes stays inside the safe integer range.
    const searchLevelBoundary = (minimum, maximum, feasible, hint = minimum) => {
        let low;
        let high;
        hint = Math.max(minimum, Math.min(maximum, hint));
        if (feasible(hint)) {
            low = hint;
            let step = 1;
            while (low < maximum) {
                high = low + Math.min(step, maximum - low);
                if (!feasible(high))
                    break;

                low = high;
                step = Math.min(Number.MAX_SAFE_INTEGER, step * 2);
            }

            if (low === maximum)
                return low;
        }
        else {
            high = hint;
            let step = 1;
            while (high > minimum) {
                low = high - Math.min(step, high - minimum);
                if (feasible(low))
                    break;

                high = low;
                step = Math.min(Number.MAX_SAFE_INTEGER, step * 2);
            }

            if (high === minimum)
                throw new RangeError(`The minimum level must be feasible.`);
        }

        while (high - low > 1) {
            const middle = low + Math.floor((high - low) / 2);
            if (feasible(middle)) {
                low = middle;
            }
            else {
                high = middle;
            }
        }

        return low;
    };

    //#endregion Monotonic searches

    let LevelCurveBase = class LevelCurveBase {
        constructor({ type, startLevel = 1, maxLevel = Number.MAX_SAFE_INTEGER } = {}) {
            if (new.target === LevelCurveBase)
                throw new Error(`LevelCurveBase is abstract.`);

            requireLevelInteger(startLevel, `Starting level`);
            requireLevelInteger(maxLevel, `Maximum level`, startLevel);
            const arithmetic = createNumericArithmetic(type);
            Object.defineProperties(this, {
                amountType: { value: type, enumerable: true },
                startLevel: { value: startLevel, enumerable: true },
                maxLevel: { value: maxLevel, enumerable: true },
                _arithmetic: { value: arithmetic }
            });
        }

        static fromCosts(costs, { type, startLevel = 1, maxLevel, strategy = `auto`, tableLevels = 10000, checkpointInterval = 128 } = {}) {
            if (Array.isArray(costs)) {
                if (strategy !== `auto` && strategy !== `table`)
                    throw new Error(`Explicit cost arrays use a table curve.`);

                return new TableLevelCurve({ type, startLevel, maxLevel, costs });
            }

            if (typeof costs !== `function`)
                throw new TypeError(`Supply a cost array or a per-level cost function.`);

            requireLevelInteger(tableLevels, `Automatic table size`);
            if (![`auto`, `table`, `incremental`].includes(strategy))
                throw new Error(`Unknown level curve strategy.`);

            if (strategy === `table` || strategy === `auto` && maxLevel !== undefined && maxLevel - startLevel <= tableLevels)
                return new TableLevelCurve({ type, startLevel, maxLevel, cost: costs });

            return new IncrementalLevelCurve({ type, startLevel, maxLevel, cost: costs, checkpointInterval });
        }

        //#region Public conversions and purchase quotes

        thresholdAt(level) {
            this._checkLevel(level);
            return this._arithmetic.publish(this._threshold(level));
        }
        costAt(level) {
            this._checkLevel(level);
            if (level === this.maxLevel)
                return null;

            return this._arithmetic.publish(this._range(level, level + 1));
        }
        costBetween(fromLevel, toLevel) {
            this._checkLevel(fromLevel);
            this._checkLevel(toLevel, fromLevel);
            return this._arithmetic.publish(this._range(fromLevel, toLevel));
        }
        levelAt(progress, { hint, maxLevel = this.maxLevel } = {}) {
            const amount = requireProgress(this._arithmetic, progress);
            this._checkLevel(maxLevel);
            if (hint !== undefined)
                this._checkLevel(hint);

            return this._position(amount, maxLevel, null, hint).level;
        }
        quote(fromLevel, levels) {
            this._checkLevel(fromLevel);
            requireLevelInteger(levels, `Requested levels`);
            return this._quote(fromLevel, fromLevel + Math.min(levels, this.maxLevel - fromLevel));
        }
        maxAffordable(fromLevel, available, { limit = this.maxLevel - fromLevel } = {}) {
            this._checkLevel(fromLevel);
            requireLevelInteger(limit, `Purchase limit`);
            const budget = requireProgress(this._arithmetic, available);
            const maximum = fromLevel + Math.min(limit, this.maxLevel - fromLevel);
            return this._quote(fromLevel, this._affordableLevel(fromLevel, maximum, budget));
        }

        //#endregion Public conversions and purchase quotes

        //#region Internal curve operations

        _checkLevel(level, minimum = this.startLevel) {
            return requireLevelInteger(level, `Level`, minimum, this.maxLevel);
        }
        _threshold(level) {
            throw new Error(`A level curve must implement its threshold function.`);
        }
        _range(fromLevel, toLevel) {
            if (fromLevel === toLevel)
                return this._arithmetic.zero;

            const before = this._threshold(fromLevel);
            const after = checkedLevelIncrease(before, this._threshold(toLevel));
            return after.subtract(before);
        }
        _cost(level) {
            return this._range(level, level + 1);
        }
        _findLevel(amount, cap, hint) {
            return searchLevelBoundary(this.startLevel, cap, level => this._threshold(level).compareTo(amount) <= 0, hint);
        }
        _estimateLevel(amount, previous) {
            return previous?.level ?? this.startLevel;
        }
        _position(amount, cap, previous = null, hint = undefined) {
            if (previous !== null && previous.cap === cap && amount.compareTo(previous.start) >= 0 && (previous.end === null || amount.compareTo(previous.end) < 0))
                return previous;

            const estimate = hint ?? this._estimateLevel(amount, previous);
            const level = this._findLevel(amount, cap, Math.min(cap, estimate));
            const start = this._threshold(level);
            if (level > this.startLevel)
                checkedLevelIncrease(this._threshold(level - 1), start);

            const end = level === cap ? null : checkedLevelIncrease(start, this._threshold(level + 1));
            if (amount.compareTo(start) < 0 || end !== null && amount.compareTo(end) >= 0)
                throw new Error(`Level curve inverse did not bracket the supplied progress.`);

            return { level, start, end, cap };
        }
        _affordableLevel(fromLevel, maximum, budget) {
            return searchLevelBoundary(fromLevel, maximum, level => this._range(fromLevel, level).compareTo(budget) <= 0);
        }
        _quote(fromLevel, toLevel, cost = this._range(fromLevel, toLevel)) {
            return Object.freeze({ fromLevel, level: toLevel, levels: toLevel - fromLevel, cost: this._arithmetic.publish(cost) });
        }

        //#endregion Internal curve operations
    }

    //#region Exact finite sums

    //Cost at transition i is p0 + p1*x + p2*x^2 + p3*x^3,
    //where x = i + polynomialOffset. The geometric component is a*r^i.
    const levelPolynomialAt = (a, coefficients, index) => {
        const x = a.from(index);
        let result = coefficients[3];
        for (let i = 2; i >= 0; i--) {
            result = result.multiply(x).add(coefficients[i]);
        }

        return result;
    };
    const levelPolynomialRange = (a, coefficients, offset, count) => {
        if (count === 0)
            return a.zero;

        //Shift the polynomial to the first purchased transition. This avoids
        //subtracting two huge, nearly equal cumulative totals for small purchases.
        const x = a.from(offset);
        const n = a.from(count);
        const [d, c, b, p] = coefficients;
        const x2 = x.multiply(x);
        const shifted0 = levelPolynomialAt(a, coefficients, offset);
        const shifted1 = c.add(b.multiply(x).multiply(2)).add(p.multiply(x2).multiply(3));
        const shifted2 = b.add(p.multiply(x).multiply(3));
        const sum1 = n.multiply(n.subtract(a.one)).divide(2);
        const sum2 = sum1.multiply(n.multiply(2).subtract(a.one)).divide(3);
        const sum3 = sum1.multiply(sum1);
        return shifted0.multiply(n).add(shifted1.multiply(sum1)).add(shifted2.multiply(sum2)).add(p.multiply(sum3));
    };

    //Compute a power and geometric sum together by doubling. Unlike division by
    //r-1 this works at r=1 and avoids cancellation for ratios very close to one.
    //For integer amounts all geometric operands are nonnegative integers: values
    //above MAX_SAFE_INTEGER are indistinguishable to any public integer budget.
    //Saturating those intermediates avoids allocating gigantic BigInts on overflow.
    const levelGeometricPair = (a, ratio, count) => {
        const limit = a.type === VariableType.INTEGER ? FractionBase.from(BigInt(Number.MAX_SAFE_INTEGER) + 1n) : null;
        const cap = value => limit !== null && value.compareTo(limit) > 0 ? limit : value;
        let power = a.one;
        let sum = a.zero;
        let factor = ratio;
        let blockSum = a.one;
        let remaining = count;
        while (remaining > 0) {
            if (remaining % 2 === 1) {
                sum = cap(sum.add(cap(power.multiply(blockSum))));
                power = cap(power.multiply(factor));
            }

            remaining = Math.floor(remaining / 2);
            if (remaining > 0) {
                blockSum = cap(blockSum.add(cap(factor.multiply(blockSum))));
                factor = cap(factor.multiply(factor));
            }
        }

        return { power, sum };
    };

    //#endregion Exact finite sums

    let FormulaLevelCurve = class FormulaLevelCurve extends LevelCurveBase {
        constructor({ type, startLevel, maxLevel, polynomial, polynomialOffset = 0, geometric, cumulative, inverse } = {}) {
            super({ type, startLevel, maxLevel });
            const a = this._arithmetic;
            if (cumulative !== undefined) {
                if (typeof cumulative !== `function` || polynomial !== undefined || geometric !== undefined || inverse !== undefined && typeof inverse !== `function`)
                    throw new TypeError(`A custom cumulative curve takes one threshold function and an optional inverse estimate.`);

                this._cumulative = cumulative;
                this._inverse = inverse ?? null;
                this.kind = `custom`;
                this.summationMethod = `provided`;
                this.inverseMethod = inverse === undefined ? `search` : `estimate`;
                if (!this._threshold(this.startLevel).equals(a.zero))
                    throw new RangeError(`Cumulative progress at the starting level must be zero.`);

                if (this.startLevel < this.maxLevel)
                    this._cost(this.startLevel);

                return;
            }

            if (inverse !== undefined)
                throw new TypeError(`Built-in formulas derive their own inverse estimates.`);

            if (polynomial === undefined && geometric === undefined)
                throw new TypeError(`Supply a polynomial, geometric term or cumulative threshold function.`);

            requireLevelInteger(polynomialOffset, `Polynomial offset`, 0, 1);
            if (polynomial !== undefined && (!Array.isArray(polynomial) || polynomial.length < 1 || polynomial.length > 4))
                throw new TypeError(`Polynomial costs require one to four coefficients in ascending degree order.`);

            this._coefficients = Object.freeze(Array.from({ length: 4 }, (_, index) => protectCalculatedValue(requireProgress(a, polynomial?.[index] ?? 0))));
            this._polynomialOffset = polynomialOffset;
            this._amplitude = a.zero;
            this._ratio = a.one;
            if (geometric !== undefined) {
                if (geometric === null || typeof geometric !== `object` || !Object.hasOwn(geometric, `base`) || !Object.hasOwn(geometric, `ratio`))
                    throw new TypeError(`A geometric term requires base and ratio.`);

                this._amplitude = protectCalculatedValue(requireProgress(a, geometric.base, true));
                this._ratio = protectCalculatedValue(requireProgress(a, geometric.ratio, true));
            }

            if (levelPolynomialAt(a, this._coefficients, polynomialOffset).add(this._amplitude).compareTo(a.zero) <= 0)
                throw new RangeError(`The first level must have a positive cost. Use polynomialOffset: 1 for pure powers.`);

            const hasPolynomial = this._coefficients.some(value => !value.isZero);
            this.kind = hasPolynomial && !this._amplitude.isZero ? `combined` : hasPolynomial ? `polynomial` : `geometric`;
            this.summationMethod = `closedForm`;
            const [d, c, b, p] = this._coefficients;
            const simplePolynomial = b.isZero && p.isZero || d.isZero && b.isZero && !p.isZero;
            this.inverseMethod = this.kind === `geometric` || this.kind === `polynomial` && simplePolynomial ? `closedForm` : `estimate`;
            this._cumulative = null;
            this._inverse = null;
        }

        _threshold(level) {
            if (this._cumulative !== null)
                return requireProgress(this._arithmetic, callLevelCurveFunction(this._cumulative, level));

            return this._range(this.startLevel, level);
        }
        _range(fromLevel, toLevel) {
            if (this._cumulative !== null)
                return super._range(fromLevel, toLevel);

            const a = this._arithmetic;
            const count = toLevel - fromLevel;
            if (count === 0)
                return a.zero;

            const first = fromLevel - this.startLevel;
            //The offset may be one beyond MAX_SAFE_INTEGER only at an exhausted
            //curve; a nonempty range always starts below its maximum.
            let cost = levelPolynomialRange(a, this._coefficients, first + this._polynomialOffset, count);
            if (!this._amplitude.isZero) {
                const power = levelGeometricPair(a, this._ratio, first).power;
                const sum = levelGeometricPair(a, this._ratio, count).sum;
                cost = cost.add(this._amplitude.multiply(power).multiply(sum));
            }

            return checkedLevelIncrease(a.zero, cost);
        }

        //#region Inverse estimates

        _estimateLevel(amount, previous) {
            if (this._cumulative !== null) {
                if (this._inverse === null)
                    return previous?.level ?? this.startLevel;

                return this._clampEstimate(callLevelCurveFunction(this._inverse, this._arithmetic.publish(amount)), true, previous);
            }

            const a = this._arithmetic;
            const xp = a.approximate(amount);
            if (amount.isZero)
                return this.startLevel;

            const [d, c, b, p] = this._coefficients.map(a.approximate);
            const offset = this._polynomialOffset;
            let estimate = Infinity;
            if (this.kind !== `geometric` && Number.isFinite(xp)) {
                let n;
                if (p === 0 && b === 0) {
                    const initial = d + c * offset;
                    if (c === 0) {
                        n = xp / initial;
                    }
                    else {
                        const k = initial - c / 2;
                        const root = Math.hypot(k, Math.sqrt(2 * c * xp));
                        n = k >= 0 ? 2 * xp / (root + k) : (root - k) / c;
                    }
                }
                else if (d === 0 && b === 0 && p > 0) {
                    const t = 2 * xp / (c + Math.hypot(c, Math.sqrt(4 * p * xp)));
                    n = (1 - 2 * offset + Math.sqrt(1 + 8 * t)) / 2;
                }
                else {
                    const degree = p > 0 ? 3 : b > 0 ? 2 : c > 0 ? 1 : 0;
                    n = ((degree + 1) * xp / [d, c, b, p][degree]) ** (1 / (degree + 1));
                }

                if (Number.isFinite(n))
                    estimate = Math.max(0, n);
            }

            if (!this._amplitude.isZero) {
                const ratio = a.approximate(this._ratio);
                const base = a.approximate(this._amplitude);
                let n;
                if (ratio === 1) {
                    n = xp / base;
                }
                else if (ratio > 0 && Number.isFinite(ratio) && base > 0 && Number.isFinite(xp)) {
                    n = Math.log1p(xp / base * (ratio - 1)) / Math.log(ratio);
                }
                else if (!a.exact && this._ratio.compareTo(a.one) > 0) {
                    n = amount.divide(this._amplitude).multiply(this._ratio.subtract(a.one)).add(a.one).log2Number() / this._ratio.log2Number();
                }

                if (Number.isFinite(n))
                    estimate = Math.min(estimate, Math.max(0, n));
            }

            return this._clampEstimate(estimate, false, previous);
        }
        _clampEstimate(value, absolute, previous) {
            if (typeof value !== `number` || !Number.isFinite(value))
                return previous?.level ?? this.startLevel;

            const relative = absolute ? value - this.startLevel : value;
            return this.startLevel + Math.min(this.maxLevel - this.startLevel, Math.max(0, Math.floor(relative)));
        }

        //#endregion Inverse estimates
    }

    //A table is shared by all trackers using this immutable curve. Values are
    //summed once at construction, rather than separately for every character.
    let TableLevelCurve = class TableLevelCurve extends LevelCurveBase {
        constructor({ type, startLevel = 1, maxLevel, costs, cost } = {}) {
            if ((costs === undefined) === (cost === undefined))
                throw new TypeError(`Supply either a cost array or a per-level cost function.`);

            if (costs !== undefined) {
                if (!Array.isArray(costs))
                    throw new TypeError(`Expected an array of level costs.`);

                const inferredMaximum = startLevel + costs.length;
                if (maxLevel !== undefined && maxLevel !== inferredMaximum)
                    throw new RangeError(`The cost array must contain one entry per level transition.`);

                maxLevel = inferredMaximum;
            }
            else if (typeof cost !== `function` || maxLevel === undefined) {
                throw new TypeError(`A table cost function requires an explicit maximum level.`);
            }

            super({ type, startLevel, maxLevel });
            const a = this._arithmetic;
            this.kind = `table`;
            this.summationMethod = `table`;
            this.inverseMethod = `binarySearch`;
            const thresholds = [a.zero];
            for (let level = startLevel; level < maxLevel; level++) {
                const value = requireProgress(a, costs === undefined ? callLevelCurveFunction(cost, level) : costs[level - startLevel], true);
                thresholds.push(protectCalculatedValue(checkedLevelIncrease(thresholds.at(-1), thresholds.at(-1).add(value))));
            }

            this._thresholds = Object.freeze(thresholds);
        }

        get cachedThresholdCount() { return this._thresholds.length; }
        _threshold(level) {
            return this._thresholds[level - this.startLevel];
        }
        _findLevel(amount, cap, hint) {
            //Both ends already exist. Binary search never calculates more costs.
            let low = this.startLevel;
            let high = cap;
            while (low < high) {
                const middle = low + Math.ceil((high - low) / 2);
                if (this._threshold(middle).compareTo(amount) <= 0) {
                    low = middle;
                }
                else {
                    high = middle - 1;
                }
            }

            return low;
        }
    };

    //An arbitrary cost function has no general finite-sum shortcut. Keep a shared
    //prefix frontier, sparse checkpoints and the preceding threshold. An isolated
    //purchase at a high level does not require constructing the prefix at all.
    let IncrementalLevelCurve = class IncrementalLevelCurve extends LevelCurveBase {
        constructor({ type, startLevel, maxLevel, cost, checkpointInterval = 128 } = {}) {
            super({ type, startLevel, maxLevel });
            if (typeof cost !== `function`)
                throw new TypeError(`An incremental curve requires a per-level cost function.`);

            requireLevelInteger(checkpointInterval, `Checkpoint interval`, 1);
            this.kind = `incremental`;
            this.summationMethod = `incremental`;
            this.inverseMethod = `checkpointSearch`;
            this._costFunction = cost;
            this._checkpointInterval = checkpointInterval;
            this._checkpoints = [this._arithmetic.zero];
            this._frontierLevel = this.startLevel;
            this._frontierThreshold = this._arithmetic.zero;
            this._previousThreshold = null;
        }

        get cachedThroughLevel() { return this._frontierLevel; }
        get cachedThresholdCount() {
            const offset = this._frontierLevel - this.startLevel;
            //The frontier and predecessor are retained even between checkpoints.
            return this._checkpoints.length + (offset % this._checkpointInterval === 0 ? 0 : 1) +
                (offset > 0 && (offset - 1) % this._checkpointInterval !== 0 ? 1 : 0);
        }
        _cost(level) {
            return requireProgress(this._arithmetic, callLevelCurveFunction(this._costFunction, level), true);
        }
        _advance() {
            const next = protectCalculatedValue(checkedLevelIncrease(this._frontierThreshold, this._frontierThreshold.add(this._cost(this._frontierLevel))));
            this._previousThreshold = this._frontierThreshold;
            this._frontierLevel++;
            this._frontierThreshold = next;
            if ((this._frontierLevel - this.startLevel) % this._checkpointInterval === 0)
                this._checkpoints.push(next);
        }
        _threshold(level) {
            while (this._frontierLevel < level) {
                this._advance();
            }

            if (level === this._frontierLevel)
                return this._frontierThreshold;

            if (level === this._frontierLevel - 1)
                return this._previousThreshold;

            const checkpoint = Math.floor((level - this.startLevel) / this._checkpointInterval);
            let total = this._checkpoints[checkpoint];
            for (let current = this.startLevel + checkpoint * this._checkpointInterval; current < level; current++) {
                total = checkedLevelIncrease(total, total.add(this._cost(current)));
            }

            return total;
        }
        _range(fromLevel, toLevel) {
            //Cost purchases use the actual costs, not the entire historic sum.
            let total = this._arithmetic.zero;
            for (let level = fromLevel; level < toLevel; level++) {
                total = checkedLevelIncrease(total, total.add(this._cost(level)));
            }

            return total;
        }
        _findLevel(amount, cap, hint) {
            if (cap >= this._frontierLevel && amount.compareTo(this._frontierThreshold) >= 0) {
                while (this._frontierLevel < cap && amount.compareTo(this._frontierThreshold) >= 0) {
                    this._advance();
                }

                return amount.compareTo(this._frontierThreshold) >= 0 ? this._frontierLevel : this._frontierLevel - 1;
            }

            //Find the last affordable checkpoint, then scan at most one interval.
            let low = 0;
            let high = Math.min(this._checkpoints.length - 1, Math.floor((cap - this.startLevel) / this._checkpointInterval));
            while (low < high) {
                const middle = low + Math.ceil((high - low) / 2);
                if (this._checkpoints[middle].compareTo(amount) <= 0) {
                    low = middle;
                }
                else {
                    high = middle - 1;
                }
            }

            let level = this.startLevel + low * this._checkpointInterval;
            let total = this._checkpoints[low];
            while (level < cap) {
                const next = checkedLevelIncrease(total, total.add(this._cost(level)));
                if (next.compareTo(amount) > 0)
                    break;

                total = next;
                level++;
            }

            return level;
        }
        _position(amount, cap, previous = null, hint = undefined) {
            if (previous !== null && previous.cap === cap && previous.end !== null && amount.compareTo(previous.end) >= 0) {
                //Most awards cross at most a few levels. Reuse the character's
                //known threshold rather than revisiting the shared checkpoint.
                let level = previous.level + 1;
                let start = previous.end;
                for (let checked = 0; checked < 8; checked++) {
                    if (level === cap)
                        return { level, start, end: null, cap };

                    if (level >= this._frontierLevel) {
                        //Maintain the shared contiguous cache when extending it.
                        const end = this._threshold(level + 1);
                        if (amount.compareTo(end) < 0)
                            return { level, start, end, cap };

                        start = end;
                    }
                    else {
                        const end = checkedLevelIncrease(start, start.add(this._cost(level)));
                        if (amount.compareTo(end) < 0)
                            return { level, start, end, cap };

                        start = end;
                    }

                    level++;
                }
            }

            return super._position(amount, cap, previous, hint);
        }
        maxAffordable(fromLevel, available, { limit = this.maxLevel - fromLevel } = {}) {
            this._checkLevel(fromLevel);
            requireLevelInteger(limit, `Purchase limit`);
            const budget = requireProgress(this._arithmetic, available);
            const maximum = fromLevel + Math.min(limit, this.maxLevel - fromLevel);
            let total = this._arithmetic.zero;
            let level = fromLevel;
            while (level < maximum) {
                const next = checkedLevelIncrease(total, total.add(this._cost(level)));
                if (next.compareTo(budget) > 0)
                    break;

                total = next;
                level++;
            }

            return this._quote(fromLevel, level, total);
        }
    };

    let ExpressionError = class ExpressionError extends Error {
        constructor(message, source = ``, position = 0, expressionName = `Expression`, cause) {
            const before = source.slice(0, position);
            const line = before.split(`\n`).length;
            const column = position - before.lastIndexOf(`\n`);
            super(`${expressionName}, line ${line}, column ${column}: ${message}`, { cause });
            Object.assign(this, { name: `ExpressionError`, expressionName, source, position, line, column });
        }
    };
    let EquationError = class EquationError extends ExpressionError {
        constructor(message, source, position = 0, equationName = `Equation`, cause) {
            super(message, source, position, equationName, cause);
            this.name = `EquationError`;
            this.equationName = equationName;
        }
    };

    const expressionNumber = (value) => {
        if (!Number.isFinite(value)) throw new RangeError(`The numeric result is not finite.`);
        return value;
    };
    const expressionNumeric = (value) => {
        if (
            (typeof value === `number` && Number.isFinite(value)) ||
            value instanceof FractionBase ||
            value instanceof BigNumber
        )
            return value;
        throw new TypeError(`Arithmetic requires finite Numbers, Fractions or BigNumbers.`);
    };
    const expressionBoolean = (value) => {
        if (typeof value !== `boolean`) throw new TypeError(`Logical operations require booleans.`);
        return value;
    };
    const expressionTruthy = (value) =>
        value instanceof FractionBase || value instanceof BigNumber ? !value.isZero : Boolean(value);
    const expressionNumericPair = (a, b, numberOperation, method) => {
        expressionNumeric(a);
        expressionNumeric(b);
        if (a instanceof FractionBase || b instanceof FractionBase) {
            if (a instanceof BigNumber || b instanceof BigNumber)
                throw new TypeError(`Mixing exact Fractions and approximate BigNumbers requires an explicit conversion.`);
            return FractionBase.from(a)[method](b);
        }
        if (a instanceof BigNumber || b instanceof BigNumber) return bigNumberOperand(a)[method](b);
        return expressionNumber(numberOperation(a, b));
    };
    const expressionCompare = (a, b) => {
        if (typeof a === `number` || a instanceof FractionBase || a instanceof BigNumber) {
            expressionNumeric(a);
            expressionNumeric(b);
            if (a instanceof FractionBase || b instanceof FractionBase) {
                if (a instanceof BigNumber || b instanceof BigNumber)
                    throw new TypeError(
                        `Mixing exact Fractions and approximate BigNumbers requires an explicit conversion.`,
                    );
                return FractionBase.from(a).compareTo(b);
            }
            if (a instanceof BigNumber || b instanceof BigNumber) return bigNumberOperand(a).compareTo(b);
            return a === b ? 0 : a < b ? -1 : 1;
        }
        if (typeof a === `boolean` || typeof b === `boolean`) {
            if (typeof a !== `boolean` || typeof b !== `boolean`)
                throw new TypeError(`Cannot compare a boolean with a number or another type.`);
            return a === b ? 0 : a ? 1 : -1;
        }
        if (typeof a === `string` && typeof b === `string`) return a === b ? 0 : a < b ? -1 : 1;
        if (a === b) return 0;
        throw new TypeError(`Values of these types cannot be ordered.`);
    };
    const expressionEqual = (a, b) => {
        const numeric = (value) => typeof value === `number` || value instanceof FractionBase || value instanceof BigNumber;
        if (numeric(a) && numeric(b)) return expressionCompare(a, b) === 0;
        return a === b;
    };
    const expressionBinaryOperations = Object.freeze({
        [`+`]: (a, b) =>
            typeof a === `string` || typeof b === `string`
                ? String(a) + String(b)
                : expressionNumericPair(a, b, (x, y) => x + y, `add`),
        [`-`]: (a, b) => expressionNumericPair(a, b, (x, y) => x - y, `subtract`),
        [`*`]: (a, b) => expressionNumericPair(a, b, (x, y) => x * y, `multiply`),
        [`/`]: (a, b) => expressionNumericPair(a, b, (x, y) => x / y, `divide`),
        [`%`]: (a, b) => expressionNumericPair(a, b, (x, y) => x % y, `mod`),
        [`^`]: (a, b) => expressionNumericPair(a, b, (x, y) => x ** y, `pow`),
        [`**`]: (a, b) => expressionNumericPair(a, b, (x, y) => x ** y, `pow`),
        [`==`]: expressionEqual,
        [`!=`]: (a, b) => !expressionEqual(a, b),
        [`===`]: expressionEqual,
        [`!==`]: (a, b) => !expressionEqual(a, b),
        [`<`]: (a, b) => expressionCompare(a, b) < 0,
        [`>`]: (a, b) => expressionCompare(a, b) > 0,
        [`<=`]: (a, b) => expressionCompare(a, b) <= 0,
        [`>=`]: (a, b) => expressionCompare(a, b) >= 0,
        [`&&`]: (a, b) => (expressionTruthy(a) ? b : a),
        [`||`]: (a, b) => (expressionTruthy(a) ? a : b),
        [`??`]: (a, b) => a ?? b,
    });
    const expressionUnary = (operation, value) => {
        if (operation === `!`) return !expressionTruthy(value);
        expressionNumeric(value);
        if (operation === `+`) return value;
        if (operation === `-`) return typeof value === `number` ? -value : value.negative();
        throw new TypeError(`Unknown unary operator '${operation}'.`);
    };
    const expressionBinary = (operation, left, right) => {
        const calculate = expressionBinaryOperations[operation];
        if (calculate === undefined) throw new TypeError(`Unknown binary operator '${operation}'.`);
        return calculate(left, right);
    };
    const expressionUnaryNumeric = (value, numberOperation, method) => {
        expressionNumeric(value);
        if (typeof value === `number`) return expressionNumber(numberOperation(value));
        if (typeof value[method] !== `function`)
            throw new TypeError(`'${method}' has no exact Fraction result; convert explicitly with number(value).`);
        return value[method]();
    };
    const expressionFunctions = new Map([
        [`abs`, [1, (x) => expressionUnaryNumeric(x, Math.abs, `abs`)]],
        [`ceil`, [1, (x) => expressionUnaryNumeric(x, Math.ceil, `ceil`)]],
        [`floor`, [1, (x) => expressionUnaryNumeric(x, Math.floor, `floor`)]],
        [`round`, [1, (x) => expressionUnaryNumeric(x, Math.round, `round`)]],
        [`trunc`, [1, (x) => expressionUnaryNumeric(x, Math.trunc, `trunc`)]],
        [`sqrt`, [1, (x) => expressionUnaryNumeric(x, Math.sqrt, `sqrt`)]],
        [`ln`, [1, (x) => expressionUnaryNumeric(x, Math.log, `ln`)]],
        [`log2`, [1, (x) => expressionUnaryNumeric(x, Math.log2, `log2`)]],
        [`log10`, [1, (x) => expressionUnaryNumeric(x, Math.log10, `log10`)]],
        [
            `log`,
            [
                2,
                (x, base) => {
                    if (x instanceof FractionBase || base instanceof FractionBase)
                        throw new TypeError(`Logarithms require an explicit conversion from exact Fractions.`);
                    return expressionNumericPair(
                        x,
                        base,
                        (a, b) => (b <= 0 || b === 1 ? NaN : Math.log(a) / Math.log(b)),
                        `log`,
                    );
                },
            ],
        ],
        [`min`, [2, (x, y) => (expressionCompare(expressionNumeric(x), expressionNumeric(y)) <= 0 ? x : y)]],
        [`max`, [2, (x, y) => (expressionCompare(expressionNumeric(x), expressionNumeric(y)) >= 0 ? x : y)]],
        [`pow`, [2, expressionBinaryOperations[`^`]]],
        [
            `clamp`,
            [
                3,
                (x, low, high) => {
                    if (expressionCompare(low, high) > 0) throw new RangeError(`Clamp minimum exceeds maximum.`);
                    return expressionCompare(x, low) < 0 ? low : expressionCompare(x, high) > 0 ? high : x;
                },
            ],
        ],
        [`number`, [1, (x) => expressionNumber(typeof expressionNumeric(x) === `number` ? x : x.toNumber())]],
        [
            `big`,
            [1, (x) => BigNumber.from(x instanceof FractionBase ? expressionNumber(x.toNumber()) : expressionNumeric(x))],
        ],
        [
            `fraction`,
            [
                1,
                (x) => {
                    if (x instanceof BigNumber)
                        throw new TypeError(`Convert a BigNumber to Number explicitly before converting it to Fraction.`);
                    return FractionBase.from(x);
                },
            ],
        ],
    ]);
    const expressionGetFunction = (name) => {
        const builtin = expressionFunctions.get(name);
        if (builtin) return builtin[1];
        const logarithm = /^log(\d+)$/.exec(name);
        return logarithm ? (x) => expressionFunctions.get(`log`)[1](x, Number(logarithm[1])) : undefined;
    };
    const expressionLiteral = (raw, numericType = `number`) => {
        if (![`number`, `fraction`, `bigNumber`].includes(numericType))
            throw new TypeError(`Unknown expression numeric type '${numericType}'.`);
        const radix = /^([+-]?)(0(?:x[0-9a-f]+|b[01]+|o[0-7]+))$/i.exec(raw);
        if (radix) {
            const integer = BigInt(radix[2]) * (radix[1] === `-` ? -1n : 1n);
            if (numericType === `fraction`) return FractionBase.from(integer);
            if (numericType === `bigNumber`) return BigNumber.parse(integer.toString()).freeze();
            return expressionNumber(Number(integer));
        }
        if (numericType === `bigNumber`) return BigNumber.parse(raw).freeze();
        const parts = /^([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)(qa|qu|sx|sp|[kmbtond])?$/i.exec(raw);
        if (!parts) throw new SyntaxError(`Invalid numeric literal '${raw}'.`);
        const suffix = parts[2] ? bigNumberSuffixes.indexOf(parts[2].toLowerCase()) * 3 : 0;
        if (numericType === `fraction`) {
            const exact = FractionBase.parse(parts[1]);
            return suffix ? exact.multiply(new Fraction(10).pow(suffix)) : exact;
        }
        return expressionNumber(Number(parts[1]) * 10 ** suffix);
    };
    const expressionEntries = (values, label) => {
        if (values instanceof Map || Object.prototype.toString.call(values) === `[object Map]`) return [...values];
        if (values !== null && typeof values === `object` && !Array.isArray(values))
            return Object.keys(values).map((name) => [name, values[name]]);
        throw new TypeError(`${label} must be a Map or a named object.`);
    };
    const expressionPrecedence = new Map([
        [`??`, 1],
        [`||`, 1],
        [`&&`, 2],
        [`==`, 3],
        [`!=`, 3],
        [`===`, 3],
        [`!==`, 3],
        [`<`, 4],
        [`>`, 4],
        [`<=`, 4],
        [`>=`, 4],
        [`+`, 5],
        [`-`, 5],
        [`*`, 6],
        [`/`, 6],
        [`%`, 6],
        [`^`, 8],
        [`**`, 8],
    ]);
    const expressionNumericToken = /(?:0x[0-9a-f]+|0b[01]+|0o[0-7]+|(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?(?:qa|qu|sx|sp|[kmbtond])?)(?![A-Za-z0-9_$])/iy;
    const expressionNameToken = /[A-Za-z_$][A-Za-z0-9_$]*|π/y;
    const expressionOperatorToken = /\*\*|&&|\|\||\?\?|===|!==|==|!=|<=|>=|[+\-*/%^!<>()?:,.\[\]{}]/y;

    class ExpressionParser {
        constructor(source, options = {}) {
            this.options = options;
            this.name = options.name ?? `Expression`;
            this.ErrorType = options.errorClass ?? ExpressionError;
            if (typeof source !== `string` || source.length > (options.maxSourceLength ?? 65536))
                throw new TypeError(
                    `Expression source must be a string of at most ${options.maxSourceLength ?? 65536} characters.`,
                );
            this.source = source;
            this.tokens = [];
            this.index = 0;
            this.depth = 0;
            let position = 0;
            while (position < source.length) {
                const code = source.charCodeAt(position);
                if (code === 32 || code === 9 || code === 10 || code === 13 || /\s/.test(source[position])) {
                    position++;
                    continue;
                }
                if (source[position] === `'` || source[position] === `"`) {
                    const start = position,
                        quote = source[position++];
                    let value = ``;
                    while (position < source.length && source[position] !== quote) {
                        let character = source[position++];
                        if (character === `\n` || character === `\r`) this.fail(`Unterminated string literal.`, start);
                        if (character === `\\`) {
                            const escape = source[position++];
                            const escapes = { n: `\n`, r: `\r`, t: `\t`, b: `\b`, f: `\f`, v: `\v`, 0: `\0` };
                            if (escape === `u` || escape === `x`) {
                                const count = escape === `u` ? 4 : 2,
                                    hex = source.slice(position, position + count);
                                if (!new RegExp(`^[0-9a-fA-F]{${count}}$`).test(hex))
                                    this.fail(`Invalid string escape.`, position - 2);
                                character = String.fromCharCode(parseInt(hex, 16));
                                position += count;
                            } else if (Object.hasOwn(escapes, escape)) character = escapes[escape];
                            else if (escape === quote || escape === `\\`) character = escape;
                            else this.fail(`Invalid string escape.`, position - 2);
                        }
                        value += character;
                    }
                    if (source[position] !== quote) this.fail(`Unterminated string literal.`, start);
                    position++;
                    this.tokens.push({
                        kind: `string`,
                        text: source.slice(start, position),
                        value,
                        position: start,
                        end: position,
                    });
                } else {
                    expressionNumericToken.lastIndex = position;
                    expressionNameToken.lastIndex = position;
                    expressionOperatorToken.lastIndex = position;
                    const numeric = expressionNumericToken.exec(source),
                        identifier = numeric ? null : expressionNameToken.exec(source),
                        operator = numeric || identifier ? null : expressionOperatorToken.exec(source);
                    const match = numeric ?? identifier ?? operator;
                    if (!match) this.fail(`Unexpected character '${source[position]}'.`, position);
                    this.tokens.push({
                        kind: numeric ? `number` : identifier ? `name` : `operator`,
                        text: match[0],
                        position,
                        end: position + match[0].length,
                    });
                    position += match[0].length;
                }
                if (this.tokens.length > (options.maxTokens ?? 4096))
                    this.fail(`Formula exceeds the ${options.maxTokens ?? 4096}-token limit.`, position);
            }
            this.tokens.push({ kind: `end`, text: ``, position: source.length, end: source.length });
        }
        fail(message, position = this.tokens[this.index]?.position ?? this.source.length) {
            throw new this.ErrorType(message, this.source, position, this.name);
        }
        expect(text) {
            if (this.tokens[this.index].text !== text) this.fail(`Expected '${text}'.`);
            return this.tokens[this.index++];
        }
        node(kind, token, fields, children = []) {
            let depth = 1;
            for (const child of children) depth = Math.max(depth, (child.depth ?? 1) + 1);
            if (depth > (this.options.maxDepth ?? 128))
                this.fail(`Formula exceeds the ${this.options.maxDepth ?? 128}-level nesting limit.`, token.position);
            return Object.freeze({ kind, position: token.position, depth, ...fields });
        }
        parse() {
            if (this.tokens[0].kind === `end`) this.fail(`Formula cannot be empty.`);
            const result = this.expression(0);
            if (this.tokens[this.index].kind !== `end`) this.fail(`Unexpected token '${this.tokens[this.index].text}'.`);
            return result;
        }
        expression(minimum) {
            if (++this.depth > (this.options.maxDepth ?? 128))
                this.fail(`Formula exceeds the ${this.options.maxDepth ?? 128}-level nesting limit.`);
            let left = this.prefix();
            while (true) {
                const token = this.tokens[this.index];
                if (token.text === `?` && minimum === 0) {
                    this.index++;
                    const whenTrue = this.expression(0);
                    this.expect(`:`);
                    const whenFalse = this.expression(0);
                    left = this.node(`conditional`, token, { condition: left, whenTrue, whenFalse }, [
                        left,
                        whenTrue,
                        whenFalse,
                    ]);
                    continue;
                }
                const precedence = expressionPrecedence.get(token.text);
                if (precedence === undefined || precedence < minimum) break;
                this.index++;
                const right = this.expression(precedence + (token.text === `^` || token.text === `**` ? 0 : 1));
                left = this.node(`binary`, token, { operation: token.text, left, right }, [left, right]);
            }
            this.depth--;
            return left;
        }
        prefix() {
            const token = this.tokens[this.index++];
            let value;
            if ([`+`, `-`, `!`].includes(token.text)) {
                const child = this.expression(7);
                return this.node(`unary`, token, { operation: token.text, child }, [child]);
            }
            if (token.text === `(`) {
                value = this.expression(0);
                this.expect(`)`);
            } else if (token.kind === `number`) {
                try {
                    value = this.node(`literal`, token, {
                        value: expressionLiteral(token.text, this.options.numericType ?? `number`),
                        raw: token.text,
                    });
                } catch (error) {
                    throw new this.ErrorType(error.message, this.source, token.position, this.name, error);
                }
            } else if (token.kind === `string`) value = this.node(`literal`, token, { value: token.value });
            else if (token.kind === `name`) {
                const special = { true: true, false: false, null: null, undefined: undefined };
                value = Object.hasOwn(special, token.text)
                    ? this.node(`literal`, token, { value: special[token.text] })
                    : this.node(`reference`, token, { name: token.text });
            } else if (token.text === `[`) {
                const elements = [];
                if (this.tokens[this.index].text !== `]`)
                    while (true) {
                        elements.push(this.expression(0));
                        if (this.tokens[this.index].text !== `,`) break;
                        this.index++;
                        if (this.tokens[this.index].text === `]`) break;
                    }
                this.expect(`]`);
                value = this.node(`array`, token, { elements: Object.freeze(elements) }, elements);
            } else if (token.text === `{`) {
                const entries = [];
                const keys = new Set();
                if (this.tokens[this.index].text !== `}`)
                    while (true) {
                        const key = this.tokens[this.index++];
                        if (![`string`, `name`, `number`].includes(key.kind))
                            this.fail(`Expected an object key.`, key.position);
                        const name = key.kind === `string` ? key.value : key.text;
                        if (keys.has(name)) this.fail(`Duplicate object key '${name}'.`, key.position);
                        keys.add(name);
                        this.expect(`:`);
                        entries.push(Object.freeze({ key: name, value: this.expression(0) }));
                        if (this.tokens[this.index].text !== `,`) break;
                        this.index++;
                        if (this.tokens[this.index].text === `}`) break;
                    }
                this.expect(`}`);
                value = this.node(
                    `object`,
                    token,
                    { entries: Object.freeze(entries) },
                    entries.map((e) => e.value),
                );
            } else this.fail(`Expected a value.`, token.position);
            while (true) {
                const next = this.tokens[this.index];
                if (next.text === `(`) {
                    this.index++;
                    const args = [];
                    if (this.tokens[this.index].text !== `)`)
                        while (true) {
                            args.push(this.expression(0));
                            if (this.tokens[this.index].text !== `,`) break;
                            this.index++;
                        }
                    this.expect(`)`);
                    value = this.node(`call`, value, { callee: value, args: Object.freeze(args) }, [value, ...args]);
                } else if (next.text === `[`) {
                    this.index++;
                    const property = this.expression(0);
                    this.expect(`]`);
                    value = this.node(`member`, next, { object: value, property, computed: true }, [value, property]);
                } else if (next.text === `.`) {
                    this.index++;
                    const property = this.tokens[this.index++];
                    if (property.kind !== `name`) this.fail(`Expected a property name.`, property.position);
                    value = this.node(`member`, next, { object: value, property: property.text, computed: false }, [value]);
                } else break;
            }
            return value;
        }
    }

    const expressionUnwrap = (value) => (value instanceof VariableBase ? value.value : value);
    const expressionReadLocal = (name, bindings) => {
        if (typeof bindings === `function`) return bindings(name);
        if (bindings instanceof Map || Object.prototype.toString.call(bindings) === `[object Map]`) {
            if (bindings.has(name)) return expressionUnwrap(bindings.get(name));
        } else if (bindings !== null && typeof bindings === `object` && Object.hasOwn(bindings, name))
            return expressionUnwrap(bindings[name]);
        throw new ReferenceError(`Unresolved local variable '${name}'.`);
    };

    const compileExpression = (sourceOrAst, options = {}) => new CompiledExpression(sourceOrAst, options);
    const Expressions = Object.freeze({
        parse: (source, options = {}) => new ExpressionParser(source, options).parse(),
        compile: compileExpression,
        literal: expressionLiteral,
        unary: expressionUnary,
        binary: expressionBinary,
        truthy: expressionTruthy,
        getFunction: expressionGetFunction,
    });


    const expressionOpcodes = Object.freeze({
        VALUE: 0,
        LOCAL: 1,
        GLOBAL: 2,
        BOUND: 3,
        UNARY: 4,
        BINARY: 5,
        BOOL: 6,
        JUMP: 7,
        FALSE: 8,
        AND: 9,
        OR: 10,
        COALESCE: 11,
        CALL: 12,
        METHOD: 13,
        MEMBER: 14,
        DUP: 15,
        ARRAY: 16,
        OBJECT: 17,
        CUSTOM: 18,
    });

    const expressionEmptyMap = new Map();
    const expressionDefaultConstants = Object.freeze({
        number: new Map([[`true`,true],[`false`,false],[`pi`,Math.PI],[`π`,Math.PI],[`e`,Math.E]]),
        bigNumber: new Map([[`true`,true],[`false`,false],[`pi`,new BigNumber(Math.PI).freeze()],[`π`,new BigNumber(Math.PI).freeze()],[`e`,new BigNumber(Math.E).freeze()]]),
        fraction: new Map([[`true`,true],[`false`,false]])
    });

    //The code and source positions are compact immutable-by-ownership numeric
    //buffers. A per-call operand stack provides reentrancy without retained frames.
    const executeExpressionProgram = (program, bindings) => {
        const { code, values, positions, boolean, source, name, ErrorType } = program;
        const stack = [];
        let pc = 0,
            position = 0;
        try {
            while (pc < code.length) {
                position = positions[pc];
                switch (code[pc++]) {
                    case 0:
                        stack.push(values[code[pc++]]);
                        break;
                    case 1:
                        stack.push(program.resolveLocal(values[code[pc++]], bindings));
                        break;
                    case 2:
                        stack.push(values[code[pc++]].value);
                        break;
                    case 3:
                        stack.push(values[code[pc++]](bindings));
                        break;
                    case 4: {
                        const operation = values[code[pc++]];
                        stack[stack.length - 1] = operation(stack[stack.length - 1]);
                        break;
                    }
                    case 5: {
                        const operation = values[code[pc++]],
                            right = stack.pop();
                        stack[stack.length - 1] = operation(stack[stack.length - 1], right);
                        break;
                    }
                    case 6:
                        stack[stack.length - 1] = boolean(stack[stack.length - 1]);
                        break;
                    case 7:
                        pc = code[pc];
                        break;
                    case 8: {
                        const target = code[pc++];
                        if (!boolean(stack.pop())) pc = target;
                        break;
                    }
                    case 9: {
                        const target = code[pc++];
                        if (!boolean(stack[stack.length - 1])) {
                            pc = target;
                        } else stack.pop();
                        break;
                    }
                    case 10: {
                        const target = code[pc++];
                        if (boolean(stack[stack.length - 1])) {
                            pc = target;
                        } else stack.pop();
                        break;
                    }
                    case 11: {
                        const target = code[pc++];
                        if (stack[stack.length - 1] !== null && stack[stack.length - 1] !== undefined) pc = target;
                        else stack.pop();
                        break;
                    }
                    case 12:
                    case 13: {
                        const method = code[pc - 1] === 13,
                            count = code[pc++],
                            start = stack.length - count;
                        const fn = stack[start - 1],
                            receiver = method ? stack[start - 2] : undefined;
                        if (typeof fn !== `function`) throw new TypeError(`Expression target is not callable.`);
                        let result;
                        if (count === 0) result = fn.call(receiver);
                        else if (count === 1) result = fn.call(receiver, stack[start]);
                        else if (count === 2) result = fn.call(receiver, stack[start], stack[start + 1]);
                        else if (count === 3) result = fn.call(receiver, stack[start], stack[start + 1], stack[start + 2]);
                        else result = fn.apply(receiver, stack.slice(start));
                        stack.length = start - (method ? 2 : 1);
                        stack.push(result);
                        break;
                    }
                    case 14: {
                        const property = stack.pop();
                        stack[stack.length - 1] = stack[stack.length - 1][property];
                        break;
                    }
                    case 15:
                        stack.push(stack[stack.length - 1]);
                        break;
                    case 16: {
                        const count = code[pc++],
                            start = stack.length - count,
                            result = stack.slice(start);
                        stack.length = start;
                        stack.push(result);
                        break;
                    }
                    case 17: {
                        const keys = values[code[pc++]],
                            start = stack.length - keys.length,
                            result = {};
                        for (let i = 0; i < keys.length; i++)
                            Object.defineProperty(result, keys[i], {
                                value: stack[start + i],
                                writable: true,
                                enumerable: true,
                                configurable: true,
                            });
                        stack.length = start;
                        stack.push(result);
                        break;
                    }
                    case 18: {
                        const functionName = values[code[pc++]],
                            count = code[pc++],
                            start = stack.length - count,
                            args = stack.slice(start);
                        stack.length = start;
                        stack.push(program.callFunction(functionName, args, bindings));
                        break;
                    }
                }
            }
            return stack[0];
        } catch (error) {
            if (error instanceof ExpressionError) throw error;
            throw new ErrorType(error?.message ?? String(error), source, position, name, error);
        }
    };

    class ExpressionCompiler {
        constructor(source, options) {
            this.source = source;
            this.options = options;
            this.name = options.name ?? `Expression`;
            this.ErrorType = options.errorClass ?? ExpressionError;
            this.globals = options.globals ?? Globals;
            if (!(this.globals instanceof GlobalVariableRegistry))
                throw new TypeError(`Expressions require an RF GlobalVariableRegistry.`);
            this.numericType = options.numericType ?? `number`;
            if (![`number`, `fraction`, `bigNumber`].includes(this.numericType))
                throw new TypeError(`Unknown expression numeric type '${this.numericType}'.`);
            const functionEntries = options.functions === undefined ? [] : expressionEntries(options.functions, `Functions`);
            this.functions = functionEntries.length ? new Map(functionEntries) : expressionEmptyMap;
            for (const [name, fn] of this.functions)
                if (!localIdentifierPattern.test(name) || typeof fn !== `function`)
                    throw new TypeError(`Expression function '${name}' must have a lowercase name and callable value.`);
            this.allowedLocals = options.localNames === undefined ? null : new Set(options.localNames);
            if (this.allowedLocals)
                for (const name of this.allowedLocals)
                    if (!localIdentifierPattern.test(name))
                        throw new TypeError(
                            `Invalid local variable identifier '${name}'; use an RF global for uppercase names.`,
                        );
            const constantEntries = options.constants === undefined ? [] : expressionEntries(options.constants, `Constants`);
            this.constants = constantEntries.length ? new Map(expressionDefaultConstants[this.numericType]) : expressionDefaultConstants[this.numericType];
            for (const [name, value] of constantEntries) {
                if (!localIdentifierPattern.test(name))
                    throw new TypeError(`Constants require lowercase names; uppercase names resolve through RF.Globals.`);
                this.constants.set(name, value instanceof BigNumber ? value.clone.freeze() : value);
            }
            this.code = [];
            this.positions = [];
            this.values = [];
            this.globalsUsed = new Set();
            this.localsUsed = new Set();
            this.visiting = new Set();
            this.globalReferences = new Map();
            this.localBindings = new Map();
        }
        fail(message, node, cause) {
            throw new this.ErrorType(message, this.source, node?.position ?? 0, this.name, cause);
        }
        emit(operation, position, ...operands) {
            const index = this.code.length;
            this.code.push(operation, ...operands);
            for (let i = 0; i <= operands.length; i++) this.positions.push(position ?? 0);
            return index;
        }
        value(value) {
            this.values.push(value);
            return this.values.length - 1;
        }
        node(node, fields) {
            //The parser already owns frozen nodes. Reuse them when child identities
            //are unchanged instead of retaining two full trees for every program.
            if (Object.isFrozen(node)) {
                let unchanged = true;
                for (const key in fields) if (node[key] !== fields[key]) { unchanged = false; break; }
                if (unchanged) return node;
            }
            return Object.freeze({ ...node, position: node.position ?? 0, ...fields });
        }
        lower(node, depth = 0) {
            if (!node || typeof node !== `object` || Array.isArray(node) || this.visiting.has(node))
                this.fail(`Invalid or cyclic expression AST.`, node);
            if (depth > (this.options.maxDepth ?? 128))
                this.fail(`Formula exceeds the ${this.options.maxDepth ?? 128}-level nesting limit.`, node);
            if (node.position !== undefined && (!Number.isSafeInteger(node.position) || node.position < 0))
                this.fail(`Invalid source position.`, node);
            this.visiting.add(node);
            let result;
            const pos = node.position ?? 0,
                op = expressionOpcodes,
                child = (value) => this.lower(value, depth + 1);
            switch (node.kind) {
                case `literal`: {
                    if (
                        this.options.formula &&
                        (node.value === null ||
                            (![`number`, `boolean`].includes(typeof node.value) &&
                                !(node.value instanceof BigNumber) &&
                                !(node.value instanceof FractionBase)))
                    )
                        this.fail(`Formula values must be numeric or boolean.`, node);
                    const value =
                        node.value instanceof BigNumber && !node.value.isFrozen ? node.value.clone.freeze() : node.value;
                    if (typeof value === `number`) expressionNumber(value);
                    if (
                        value !== null &&
                        typeof value === `object` &&
                        !(value instanceof BigNumber) &&
                        !(value instanceof FractionBase)
                    )
                        this.fail(`Object literals must use array or object AST nodes.`, node);
                    this.emit(op.VALUE, pos, this.value(value));
                    result = this.node(node, { value });
                    break;
                }
                case `reference`: {
                    const name = node.name;
                    if (typeof name !== `string`) this.fail(`Invalid reference name.`, node);
                    if (globalIdentifierPattern.test(name)) {
                        if (this.options.constantOnly) this.fail(`Constants cannot read global variables.`, node);
                        this.globalsUsed.add(name);
                        if (!this.globalReferences.has(name))
                            this.globalReferences.set(name, this.value(this.globals.reference(name)));
                        this.emit(op.GLOBAL, pos, this.globalReferences.get(name));
                    } else if (this.constants.has(name)) this.emit(op.VALUE, pos, this.value(this.constants.get(name)));
                    else if (this.functions.has(name) || expressionGetFunction(name))
                        this.emit(op.VALUE, pos, this.value(this.functions.get(name) ?? expressionGetFunction(name)));
                    else {
                        if (!localIdentifierPattern.test(name))
                            this.fail(
                                `Invalid local identifier '${name}'; locals must begin with a lowercase letter.`,
                                node,
                            );
                        if (this.allowedLocals && !this.allowedLocals.has(name)) this.fail(`Unknown name '${name}'.`, node);
                        this.localsUsed.add(name);
                        if (this.options.bindLocal) {
                            if (!this.localBindings.has(name))
                                this.localBindings.set(name, this.value(this.options.bindLocal(name)));
                            this.emit(op.BOUND, pos, this.localBindings.get(name));
                        } else this.emit(op.LOCAL, pos, this.value(name));
                    }
                    result = this.node(node);
                    break;
                }
                case `unary`: {
                    if (![`+`, `-`, `!`].includes(node.operation))
                        this.fail(`Unknown unary operator '${node.operation}'.`, node);
                    const item = child(node.child);
                    this.emit(
                        op.UNARY,
                        pos,
                        this.value(
                            node.operation === `!`
                                ? this.options.strictBoolean
                                    ? (value) => !expressionBoolean(value)
                                    : (value) => !expressionTruthy(value)
                                : node.operation === `+`
                                  ? expressionNumeric
                                  : (value) => expressionUnary(`-`, value),
                        ),
                    );
                    result = this.node(node, { child: item });
                    break;
                }
                case `binary`: {
                    let operation = expressionBinaryOperations[node.operation];
                    if (!operation) this.fail(`Unknown binary operator '${node.operation}'.`, node);
                    if (this.options.formula && [`==`, `===`, `!=`, `!==`].includes(node.operation))
                        operation =
                            node.operation === `==` || node.operation === `===`
                                ? (a, b) => expressionCompare(a, b) === 0
                                : (a, b) => expressionCompare(a, b) !== 0;
                    const left = child(node.left);
                    let right;
                    if ([`&&`, `||`, `??`].includes(node.operation)) {
                        const jump = this.emit(
                            node.operation === `&&` ? op.AND : node.operation === `||` ? op.OR : op.COALESCE,
                            pos,
                            0,
                        );
                        right = child(node.right);
                        if (node.operation !== `??` && this.options.strictBoolean) this.emit(op.BOOL, pos);
                        this.code[jump + 1] = this.code.length;
                    } else {
                        right = child(node.right);
                        this.emit(op.BINARY, pos, this.value(operation));
                    }
                    result = this.node(node, { left, right });
                    break;
                }
                case `conditional`: {
                    const condition = child(node.condition),
                        branch = this.emit(op.FALSE, pos, 0),
                        whenTrue = child(node.whenTrue),
                        jump = this.emit(op.JUMP, pos, 0);
                    this.code[branch + 1] = this.code.length;
                    const whenFalse = child(node.whenFalse);
                    this.code[jump + 1] = this.code.length;
                    result = this.node(node, { condition, whenTrue, whenFalse });
                    break;
                }
                case `call`: {
                    if (!Array.isArray(node.args)) this.fail(`Call arguments must be an array.`, node);
                    const callee = node.callee ?? { kind: `reference`, name: node.name, position: pos };
                    if (this.options.formula && callee.kind !== `reference`)
                        this.fail(`Formula calls require a named function.`, node);
                    if (
                        this.options.formula &&
                        callee.kind === `reference` &&
                        !this.functions.has(callee.name) &&
                        !expressionGetFunction(callee.name)
                    )
                        this.fail(`Unknown function '${callee.name}'.`, node);
                    const builtin =
                        callee.kind === `reference` && !this.functions.has(callee.name)
                            ? expressionFunctions.get(callee.name)
                            : undefined;
                    const arity =
                        builtin?.[0] ?? (callee.kind === `reference` && /^log\d+$/.test(callee.name) ? 1 : undefined);
                    if (arity !== undefined && node.args.length !== arity)
                        this.fail(`'${callee.name}' requires ${arity} argument(s), got ${node.args.length}.`, node);
                    if (this.options.validateCall && callee.kind === `reference`)
                        this.options.validateCall(callee.name, node.args, node);
                    const custom =
                        this.options.callFunction && callee.kind === `reference` && this.functions.has(callee.name);
                    let normalizedCallee = callee;
                    if (!custom) {
                        if (callee.kind === `member`) {
                            if (
                                typeof callee.computed !== `boolean` ||
                                (!callee.computed && typeof callee.property !== `string`)
                            )
                                this.fail(`Invalid member access.`, callee);
                            const object = child(callee.object);
                            this.emit(op.DUP, pos);
                            const property = callee.computed ? child(callee.property) : callee.property;
                            if (!callee.computed) this.emit(op.VALUE, pos, this.value(property));
                            this.emit(op.MEMBER, pos);
                            normalizedCallee = this.node(callee, { object, property });
                        } else normalizedCallee = child(callee);
                    }
                    const args = node.args.map(child);
                    if (custom) this.emit(op.CUSTOM, pos, this.value(callee.name), args.length);
                    else this.emit(callee.kind === `member` ? op.METHOD : op.CALL, pos, args.length);
                    result = this.node(node, { callee: normalizedCallee, args: Object.freeze(args) });
                    break;
                }
                case `member`: {
                    if (this.options.formula) this.fail(`Member access is not a formula operation.`, node);
                    if (typeof node.computed !== `boolean` || (!node.computed && typeof node.property !== `string`))
                        this.fail(`Invalid member access.`, node);
                    const object = child(node.object),
                        property = node.computed ? child(node.property) : node.property;
                    if (!node.computed) this.emit(op.VALUE, pos, this.value(property));
                    this.emit(op.MEMBER, pos);
                    result = this.node(node, { object, property });
                    break;
                }
                case `array`: {
                    if (this.options.formula || !Array.isArray(node.elements)) this.fail(`Invalid array expression.`, node);
                    const elements = node.elements.map(child);
                    this.emit(op.ARRAY, pos, elements.length);
                    result = this.node(node, { elements: Object.freeze(elements) });
                    break;
                }
                case `object`: {
                    if (this.options.formula || !Array.isArray(node.entries)) this.fail(`Invalid object expression.`, node);
                    const seen = new Set(),
                        entries = node.entries.map((entry) => {
                            if (!entry || typeof entry.key !== `string` || seen.has(entry.key))
                                this.fail(`Invalid or duplicate object field.`, node);
                            seen.add(entry.key);
                            return Object.freeze({ key: entry.key, value: child(entry.value) });
                        });
                    this.emit(op.OBJECT, pos, this.value(entries.map((entry) => entry.key)));
                    result = this.node(node, { entries: Object.freeze(entries) });
                    break;
                }
                default:
                    this.fail(`Unknown expression AST kind '${node.kind}'.`, node);
            }
            this.visiting.delete(node);
            return result;
        }
        finish() {
            return {
                code: Uint32Array.from(this.code),
                positions: Uint32Array.from(this.positions),
                values: this.values,
                resolveLocal: this.options.resolveLocal ?? expressionReadLocal,
                callFunction: this.options.callFunction,
                boolean: this.options.strictBoolean ? expressionBoolean : expressionTruthy,
                source: this.source,
                name: this.name,
                ErrorType: this.ErrorType,
            };
        }
    }

    let CompiledExpression = class CompiledExpression {
        #program;
        constructor(sourceOrAst, options = {}) {
            this.name = options.name ?? `Expression`;
            this.source = typeof sourceOrAst === `string` ? sourceOrAst : (options.source ?? ``);
            const compiler = new ExpressionCompiler(this.source, options);
            const tree = typeof sourceOrAst === `string` ? new ExpressionParser(sourceOrAst, options).parse() : sourceOrAst;
            const normalized = compiler.lower(tree);
            this.position = normalized.position ?? 0;
            //The typed Equation facade exposes values, not syntax trees. Its
            //instruction positions suffice for diagnostics after construction.
            this.ast = options.retainAst === false ? null : normalized;
            this.numericType = compiler.numericType;
            this.globals = compiler.globals;
            this.globalNames = Object.freeze([...compiler.globalsUsed]);
            this.localNames = Object.freeze([...compiler.localsUsed]);
            this.#program = compiler.finish();
            Object.freeze(this);
        }
        evaluate(bindings = {}) {
            return executeExpressionProgram(this.#program, bindings);
        }
    };


    const equationTypes = new Set([`number`, `bigNumber`, `fraction`, `boolean`]);
    const equationSnapshot = (value) => {
        if (value instanceof BigNumber) return value.isFrozen ? value : value.clone.freeze();
        if (
            value instanceof FractionBase ||
            typeof value === `boolean` ||
            (typeof value === `number` && Number.isFinite(value))
        )
            return value;
        throw new TypeError(`Formula values must be finite Numbers, Fractions, BigNumbers, or booleans.`);
    };
    const equationReadVariable = (value) => {
        if (typeof value === `function`) return equationSnapshot(value());
        if (
            value !== null &&
            typeof value === `object` &&
            !(value instanceof BigNumber) &&
            !(value instanceof FractionBase) &&
            `value` in value
        )
            return equationSnapshot(value.value);
        return equationSnapshot(value);
    };
    const equationHasBinding = (bindings, name) =>
        bindings instanceof Map || Object.prototype.toString.call(bindings) === `[object Map]`
            ? bindings.has(name)
            : Object.hasOwn(bindings, name);
    const equationGetBinding = (bindings, name) =>
        bindings instanceof Map || Object.prototype.toString.call(bindings) === `[object Map]`
            ? bindings.get(name)
            : bindings[name];
    const equationEmptyParameters = Object.freeze([]);
    const equationParameterReader = (index) => (context) => context.parameters[index];
    const equationVariableReader = (name, variable) => {
        const dynamic = typeof variable === `function` ||
            variable !== null && typeof variable === `object` &&
            !(variable instanceof BigNumber) && !(variable instanceof FractionBase) && `value` in variable;
        return context => {
            if (context.overrides !== undefined && equationHasBinding(context.overrides, name))
                return equationReadVariable(equationGetBinding(context.overrides, name));
            return dynamic ? equationReadVariable(variable) : variable;
        };
    };
    function equationCallFunction(name, args, context) {
        return this._equations.get(name)._evaluate(args, undefined, context.stack);
    }

    //Equation remains the typed, declared-binding facade. GrammarForge and
    //ScriptForge use the same RF parser, operators, globals and compiler directly.
    let Equation = class Equation {
        constructor(
            name,
            source,
            {
                type = `number`,
                numericType = type === `bigNumber` ? `bigNumber` : type === `fraction` ? `fraction` : `number`,
                variables = {},
                parameters = [],
                constants = {},
                equations = {},
                globals = Globals,
            } = {},
        ) {
            if (typeof name !== `string` || !name.trim()) throw new TypeError(`Equation name must be a nonempty string.`);
            if (typeof source !== `string` || source.length > 65536)
                throw new TypeError(`Equation source must be a string of at most 65536 characters.`);
            if (!equationTypes.has(type) || ![`number`, `bigNumber`, `fraction`].includes(numericType))
                throw new TypeError(`Unknown Equation result or numeric type.`);
            if (!Array.isArray(parameters))
                throw new TypeError(`Equation parameters must be an array of names or descriptors.`);
            Object.assign(this, { name, source, equationString: source, type, numericType, globals });
            this._variables = new Map();
            this._parameters = [];
            this._constants = new Map();
            this._equations = new Map();
            const symbols = new Set([`pi`, `π`, `e`, `true`, `false`]);
            const reserve = (key) => {
                if (typeof key !== `string` || !localIdentifierPattern.test(key))
                    throw new TypeError(
                        `Invalid local formula name '${key}'; locals and parameters begin with lowercase letters. Register uppercase names in RF.Globals.`,
                    );
                if (symbols.has(key) || expressionGetFunction(key))
                    throw new TypeError(`Formula name '${key}' is already defined or reserved.`);
                symbols.add(key);
            };
            const functions = Object.create(null);
            for (const [key, equation] of expressionEntries(equations, `Subequations`)) {
                reserve(key);
                if (!(equation instanceof Equation)) throw new TypeError(`Subequation '${key}' must be an Equation.`);
                this._equations.set(key, equation);
                functions[key] = () => {};
            }
            for (const [key, value] of expressionEntries(constants, `Constants`)) {
                reserve(key);
                let constant = value;
                if (typeof value === `string`) {
                    const tree = Expressions.parse(value, { name, numericType, errorClass: EquationError });
                    const rejectSubequations = (node) => {
                        if (
                            node.kind === `call` &&
                            node.callee?.kind === `reference` &&
                            this._equations.has(node.callee.name)
                        )
                            throw new EquationError(
                                `Constants cannot call application subequations.`,
                                value,
                                node.position,
                                name,
                            );
                        for (const v of Object.values(node))
                            if (v && typeof v === `object`) {
                                if (Array.isArray(v)) {
                                    for (const item of v)
                                        if (item?.kind) rejectSubequations(item);
                                } else if (v.kind) rejectSubequations(v);
                            }
                    };
                    rejectSubequations(tree);
                    constant = compileExpression(tree, {
                        name,
                        source: value,
                        numericType,
                        globals,
                        constants: this._constants,
                        localNames: [],
                        formula: true,
                        strictBoolean: true,
                        constantOnly: true,
                        errorClass: EquationError,
                    }).evaluate();
                }
                this._constants.set(key, equationSnapshot(constant));
            }
            for (const parameter of parameters) {
                const descriptor = typeof parameter === `string` ? { name: parameter } : parameter;
                if (descriptor === null || typeof descriptor !== `object`)
                    throw new TypeError(`Invalid Equation parameter.`);
                reserve(descriptor.name);
                if (descriptor.type !== undefined && !equationTypes.has(descriptor.type))
                    throw new TypeError(`Unknown parameter type '${descriptor.type}'.`);
                this._parameters.push(
                    Object.freeze({
                        name: descriptor.name,
                        type: descriptor.type,
                        hasDefault: Object.hasOwn(descriptor, `defaultValue`),
                        defaultValue: Object.hasOwn(descriptor, `defaultValue`)
                            ? equationSnapshot(descriptor.defaultValue)
                            : undefined,
                    }),
                );
            }
            for (const [key, value] of expressionEntries(variables, `Variables`)) {
                reserve(key);
                this._variables.set(
                    key,
                    typeof value === `function` ||
                        (value !== null &&
                            typeof value === `object` &&
                            !(value instanceof BigNumber) &&
                            !(value instanceof FractionBase) &&
                            `value` in value)
                        ? value
                        : equationSnapshot(value),
                );
            }
            const indices = new Map(this._parameters.map((parameter, index) => [parameter.name, index]));
            const bindLocal = (key) => {
                if (indices.has(key)) return equationParameterReader(indices.get(key));
                return equationVariableReader(key, this._variables.get(key));
            };
            this._expression = compileExpression(source, {
                name,
                numericType,
                globals,
                constants: this._constants,
                localNames: [...indices.keys(), ...this._variables.keys()],
                functions,
                formula: true,
                strictBoolean: true,
                errorClass: EquationError,
                bindLocal,
                retainAst: false,
                callFunction: this._equations.size ? equationCallFunction.bind(this) : undefined,
                validateCall: (key, args, node) => {
                    const equation = this._equations.get(key);
                    if (!equation) return;
                    const count = equation._parameters.length,
                        minimum = equation._parameters.reduce((n, p, index) => (p.hasDefault ? n : index + 1), 0);
                    if (args.length < minimum || args.length > count)
                        throw new EquationError(
                            `'${key}' requires ${minimum === count ? count : `${minimum} to ${count}`} argument(s), got ${args.length}.`,
                            source,
                            node.position,
                            name,
                        );
                },
            });
            this._position = this._expression.position;
            Object.freeze(this._parameters);
        }
        static create(name, source, options = {}) {
            return new this(name, source, options);
        }
        get parameterNames() {
            return this._parameters.map((p) => p.name);
        }
        get variableNames() {
            return [...this._variables.keys()];
        }
        get globalNames() {
            return this._expression.globalNames;
        }
        toString() {
            return `${this.name}(${this.parameterNames.join(`, `)}) = ${this.source}`;
        }
        _evaluate(args = {}, overrides, stack) {
            if (stack?.includes(this)) throw new EquationError(`Circular subequation call.`, this.source, 0, this.name);
            if (!Array.isArray(args) && (args === null || typeof args !== `object`))
                throw new TypeError(`Equation arguments must be an array or named object.`);
            const parameters = this._parameters.length ? new Array(this._parameters.length) : equationEmptyParameters;
            for (let index = 0; index < this._parameters.length; index++) {
                const parameter = this._parameters[index],
                    present = Array.isArray(args) ? index < args.length : Object.hasOwn(args, parameter.name);
                if (!present && !parameter.hasDefault)
                    throw new EquationError(`Missing argument '${parameter.name}'.`, this.source, 0, this.name);
                const value = equationSnapshot(
                    present ? (Array.isArray(args) ? args[index] : args[parameter.name]) : parameter.defaultValue,
                );
                if (
                    parameter.type !== undefined &&
                    (parameter.type === `bigNumber`
                        ? !(value instanceof BigNumber)
                        : parameter.type === `fraction`
                          ? !(value instanceof FractionBase)
                          : typeof value !== parameter.type)
                )
                    throw new EquationError(
                        `Argument '${parameter.name}' must be ${parameter.type}.`,
                        this.source,
                        0,
                        this.name,
                    );
                parameters[index] = value;
            }
            if (Array.isArray(args) && args.length > this._parameters.length)
                throw new EquationError(`Too many arguments.`, this.source, 0, this.name);
            if (!Array.isArray(args))
                for (const key of Object.keys(args))
                    if (!this._parameters.some((p) => p.name === key))
                        throw new EquationError(`Unknown argument '${key}'.`, this.source, 0, this.name);
            if (overrides !== undefined)
                for (const [key] of expressionEntries(overrides, `Variable overrides`))
                    if (!this._variables.has(key))
                        throw new EquationError(`Unknown variable override '${key}'.`, this.source, 0, this.name);
            const callStack = stack ?? (this._equations.size ? [] : null);
            callStack?.push(this);
            try {
                const result = this._expression.evaluate({ parameters, overrides, stack: callStack });
                if (this.type === `bigNumber`) {
                    if (result instanceof FractionBase)
                        throw new TypeError(`Convert a Fraction explicitly before returning a BigNumber.`);
                    return BigNumber.from(expressionNumeric(result));
                }
                if (this.type === `fraction`) {
                    if (result instanceof BigNumber)
                        throw new TypeError(`Convert a BigNumber explicitly before returning a Fraction.`);
                    return FractionBase.from(expressionNumeric(result));
                }
                if (this.type === `boolean`) return expressionBoolean(result);
                if (typeof result !== `number`)
                    throw new TypeError(`Expected a Number result; use number(value) to convert a BigNumber or Fraction.`);
                return expressionNumber(result);
            } catch (error) {
                if (error instanceof ExpressionError) throw error;
                throw new EquationError(error.message, this.source, this._position, this.name, error);
            } finally {
                callStack?.pop();
            }
        }
        evaluate = (args = {}, overrides) => this._evaluate(args, overrides);
        getValue = (...args) => this._evaluate(args);
        getTreeValue = (...args) => this._evaluate(args);
        getValueNewVariables = (variables, ...args) =>
            this._evaluate(
                args,
                Array.isArray(variables) ? new Map(variables.map((variable) => [variable.name, variable])) : variables,
            );
        getTreeValueNewVariables = (variables, ...args) => this.getValueNewVariables(variables, ...args);
        get value() {
            return this._evaluate();
        }
        get treeValue() {
            return this._evaluate();
        }
        toVariable(name = this.name, args = {}) {
            const type =
                this.type === `bigNumber`
                    ? VariableType.BIG_NUMBER
                    : this.type === `fraction`
                      ? VariableType.FRACTION
                      : this.type === `boolean`
                        ? VariableType.BOOLEAN
                        : VariableType.NUMBER;
            return new DependentVariable(name, () => this.evaluate(typeof args === `function` ? args() : args), { type });
        }
    };
    let NumberEquation = class NumberEquation extends Equation {
        constructor(name, source, options = {}) {
            super(name, source, { ...options, type: `number` });
        }
    };
    let BigNumberEquation = class BigNumberEquation extends Equation {
        constructor(name, source, options = {}) {
            super(name, source, { ...options, type: `bigNumber` });
        }
    };
    let FractionEquation = class FractionEquation extends Equation {
        constructor(name, source, options = {}) {
            super(name, source, { ...options, type: `fraction` });
        }
    };
    let BooleanEquation = class BooleanEquation extends Equation {
        constructor(name, source, options = {}) {
            super(name, source, { ...options, type: `boolean` });
        }
    };


    //#region Linked containers

    const dequeNodeData = new WeakMap();
    const dequeNodeToken = Symbol(`DequeNode`);

    let DequeNode = class DequeNode {
        constructor(owner, value, token) {
            if (token !== dequeNodeToken)
                throw new Error(`Deque nodes are created by Deque.`);

            dequeNodeData.set(this, { owner, value, next: null, prev: null });
        }
        get value() {
            return dequeNodeData.get(this).value;
        }
        get isAttached() {
            return dequeNodeData.get(this).owner !== null;
        }
    };

    let Deque = class Deque {
        constructor(values = []) {
            this._head = null;
            this._tail = null;
            this._size = 0;
            this._version = 0;
            for (const value of values) {
                this.add(value);
            }
        }
        get size() {
            return this._size;
        }
        get isEmpty() {
            return this._size === 0;
        }
        get first() {
            return this._head?.value;
        }
        get second() {
            return this._head === null ? undefined : dequeNodeData.get(this._head).next?.value;
        }
        get last() {
            return this._tail?.value;
        }

        add = (value) => {
            const node = new DequeNode(this, value, dequeNodeToken);
            const data = dequeNodeData.get(node);
            data.prev = this._tail;
            if (this._tail !== null) {
                dequeNodeData.get(this._tail).next = node;
            }
            else {
                this._head = node;
            }

            this._tail = node;
            this._size++;
            this._version++;
            return node;
        }
        addToFront = (value) => {
            const node = new DequeNode(this, value, dequeNodeToken);
            const data = dequeNodeData.get(node);
            data.next = this._head;
            if (this._head !== null) {
                dequeNodeData.get(this._head).prev = node;
            }
            else {
                this._tail = node;
            }

            this._head = node;
            this._size++;
            this._version++;
            return node;
        }
        popFirst = () => {
            if (this._head === null)
                return undefined;

            const value = this._head.value;
            this.removeNode(this._head);
            return value;
        }
        popLast = () => {
            if (this._tail === null)
                return undefined;

            const value = this._tail.value;
            this.removeNode(this._tail);
            return value;
        }
        next = () => {
            this.popFirst();
            return !this.isEmpty;
        }
        prev = () => {
            this.popLast();
            return !this.isEmpty;
        }
        updateFirst = (value) => {
            if (this._head === null)
                throw new Error(`Queue is empty.`);

            dequeNodeData.get(this._head).value = value;
            this._version++;
        }
        removeNode = (node) => {
            const data = dequeNodeData.get(node);
            if (data === undefined)
                throw new Error(`Expected a deque node.`);

            if (data.owner === null)
                return false;

            if (data.owner !== this)
                throw new Error(`Node belongs to another deque.`);

            if (data.prev === null) {
                this._head = data.next;
            }
            else {
                dequeNodeData.get(data.prev).next = data.next;
            }

            if (data.next === null) {
                this._tail = data.prev;
            }
            else {
                dequeNodeData.get(data.next).prev = data.prev;
            }

            data.owner = null;
            data.next = null;
            data.prev = null;
            this._size--;
            this._version++;
            return true;
        }
        removeWhere = (predicate) => {
            if (typeof predicate !== `function`)
                throw new Error(`Predicate must be a function.`);

            let removed = 0;
            for (const node of this.nodeIterator()) {
                if (predicate(node.value) && this.removeNode(node))
                    removed++;
            }

            return removed;
        }
        clear = () => {
            while (this._head !== null) {
                this.removeNode(this._head);
            }
        }

        //Ordinary iteration detects changes; node iteration is a removable snapshot.
        *[Symbol.iterator]() {
            const version = this._version;
            let node = this._head;
            while (node !== null) {
                if (version !== this._version)
                    throw new Error(`Deque changed during iteration.`);

                yield node.value;
                if (version !== this._version)
                    throw new Error(`Deque changed during iteration.`);

                node = dequeNodeData.get(node).next;
            }
        }
        *reverseIterator() {
            const version = this._version;
            let node = this._tail;
            while (node !== null) {
                if (version !== this._version)
                    throw new Error(`Deque changed during iteration.`);

                yield node.value;
                if (version !== this._version)
                    throw new Error(`Deque changed during iteration.`);

                node = dequeNodeData.get(node).prev;
            }
        }
        *nodeIterator() {
            const nodes = [];
            let node = this._head;
            while (node !== null) {
                nodes.push(node);
                node = dequeNodeData.get(node).next;
            }

            for (const entry of nodes) {
                if (dequeNodeData.get(entry).owner === this)
                    yield entry;
            }
        }
    };

    let Queue = class Queue {
        constructor(values = []) {
            this._items = new Deque(values);
        }
        get size() {
            return this._items.size;
        }
        get isEmpty() {
            return this._items.isEmpty;
        }
        get first() {
            return this._items.first;
        }
        get second() {
            return this._items.second;
        }
        get last() {
            return this._items.last;
        }
        add = (value) => {
            this._items.add(value);
        }
        enqueue = (value) => {
            this.add(value);
        }
        dequeue = () => this._items.popFirst();
        next = () => this._items.next();
        updateFirst = (value) => this._items.updateFirst(value);
        clear = () => this._items.clear();
        [Symbol.iterator]() {
            return this._items[Symbol.iterator]();
        }
    };

    //#endregion Linked containers

    const nodeHandleData = new WeakMap();
    const nodeHandleToken = Symbol(`NodeHandle`);

    let NodeHandle = class NodeHandle {
        constructor(owner, value, index, token) {
            if (token !== nodeHandleToken)
                throw new Error(`Node handles are created by NodeArray.`);

            nodeHandleData.set(this, { owner, value, index });
        }
        get value() {
            const data = nodeHandleData.get(this);
            data.owner?._trackRead();
            return data.value;
        }
        set value(value) {
            const data = this._attachedData();
            data.owner.set(data.index, value);
        }
        get index() {
            const data = nodeHandleData.get(this);
            data.owner?._trackRead();
            return data.index;
        }
        get owner() {
            const data = nodeHandleData.get(this);
            data.owner?._trackRead();
            return data.owner;
        }
        get next() {
            const data = this._attachedData();
            return data.owner.get(data.index + 1);
        }
        get prev() {
            const data = this._attachedData();
            return data.owner.get(data.index - 1);
        }
        remove = () => {
            const data = nodeHandleData.get(this);
            return data.owner === null ? false : data.owner.remove(this);
        }
        removeGetNext = () => {
            const next = this.next;
            this.remove();
            return next;
        }
        removeGetPrev = () => {
            const prev = this.prev;
            this.remove();
            return prev;
        }
        insertBefore = (value) => {
            const data = this._attachedData();
            const index = data.index;
            data.owner.splice(index, 0, value);
            return data.owner.get(index);
        }
        insertAfter = (value) => {
            const data = this._attachedData();
            const index = data.index + 1;
            data.owner.splice(index, 0, value);
            return data.owner.get(index);
        }
        _attachedData() {
            const data = nodeHandleData.get(this);
            if (data.owner === null)
                throw new Error(`Node handle is no longer attached.`);

            return data;
        }
    };

    let NodeArray = class NodeArray extends ReactiveCollectionBase {
        //#region Membership and snapshots

        constructor(name, values = []) {
            super(name);
            this._nodes = [...values].map((value, index) => new NodeHandle(this, value, index, nodeHandleToken));
        }
        get length() {
            this._trackRead();
            return this._nodes.length;
        }
        get = (index) => {
            this._trackRead();
            if (!Number.isSafeInteger(index))
                throw new Error(`Node index must be a safe integer.`);

            return this._nodes[index];
        }
        at = (index) => {
            if (!Number.isSafeInteger(index))
                throw new Error(`Node index must be a safe integer.`);

            return this.get(index < 0 ? this._nodes.length + index : index);
        }
        indexOf = (node) => {
            this._trackRead();
            const data = nodeHandleData.get(node);
            return data?.owner === this ? data.index : -1;
        }
        toArray = () => {
            this._trackRead();
            return [...this._nodes];
        }
        [Symbol.iterator]() {
            return this.toArray()[Symbol.iterator]();
        }
        values = () => this.toArray().map(node => node.value)[Symbol.iterator]();
        map = (callback) => this.toArray().map((node, index) => callback(node, index, this));
        filter = (callback) => this.toArray().filter((node, index) => callback(node, index, this));
        find = (callback) => this.toArray().find((node, index) => callback(node, index, this));
        forEach = (callback) => this.toArray().forEach((node, index) => callback(node, index, this));
        reduce = (callback, ...initial) => this.toArray().reduce((value, node, index) => callback(value, node, index, this), ...initial);

        //#endregion Membership and snapshots

        //#region Changes

        push = (value) => {
            this._assertMutable();
            const node = new NodeHandle(this, value, this._nodes.length, nodeHandleToken);
            this._nodes.push(node);
            this._changed();
            return node;
        }
        unshift = (value) => {
            this._assertMutable();
            const node = new NodeHandle(this, value, 0, nodeHandleToken);
            this._nodes.unshift(node);
            this._reindex(1);
            this._changed();
            return node;
        }
        pop = () => {
            this._assertMutable();
            if (this._nodes.length === 0)
                return undefined;

            return this.splice(this._nodes.length - 1, 1)[0];
        }
        shift = () => {
            this._assertMutable();
            if (this._nodes.length === 0)
                return undefined;

            return this.splice(0, 1)[0];
        }
        set = (index, value) => {
            this._assertMutable();
            if (!Number.isSafeInteger(index) || index < 0 || index >= this._nodes.length)
                throw new Error(`Node index is out of range.`);

            const data = nodeHandleData.get(this._nodes[index]);
            if (Object.is(data.value, value))
                return false;

            data.value = value;
            this._changed();
            return true;
        }
        remove = (node) => {
            this._assertMutable();
            const data = nodeHandleData.get(node);
            if (data === undefined)
                throw new Error(`Expected a NodeHandle.`);

            if (data.owner === null)
                return false;

            if (data.owner !== this)
                throw new Error(`Node belongs to another array.`);

            this.splice(data.index, 1);
            return true;
        }
        splice = (start, deleteCount = this._nodes.length, ...values) => {
            this._assertMutable();
            if (!Number.isSafeInteger(start) || !Number.isSafeInteger(deleteCount) || deleteCount < 0)
                throw new Error(`Splice requires a safe integer start and non-negative delete count.`);

            const index = start < 0 ? Math.max(0, this._nodes.length + start) : Math.min(start, this._nodes.length);
            const count = Math.min(deleteCount, this._nodes.length - index);
            if (count === 0 && values.length === 0)
                return [];

            const added = values.map((value, offset) => new NodeHandle(this, value, index + offset, nodeHandleToken));
            const removed = this._nodes.splice(index, count, ...added);
            for (const node of removed) {
                const data = nodeHandleData.get(node);
                data.owner = null;
                data.index = -1;
            }

            this._reindex(index + added.length);
            this._changed();
            return removed;
        }
        clear = () => this.splice(0, this._nodes.length);
        replaceAll = (values) => {
            this._assertMutable();
            const next = [...values];
            if (next.length === this._nodes.length && next.every((value, index) => Object.is(value, nodeHandleData.get(this._nodes[index]).value)))
                return [];

            const replacement = next.map((value, index) => new NodeHandle(this, value, index, nodeHandleToken));
            const removed = this._nodes;
            for (const node of removed) {
                const data = nodeHandleData.get(node);
                data.owner = null;
                data.index = -1;
            }

            this._nodes = replacement;
            this._changed();
            return removed;
        }
        _reindex(start) {
            for (let index = start; index < this._nodes.length; index++) {
                nodeHandleData.get(this._nodes[index]).index = index;
            }
        }

        //#endregion Changes
    };

    const Sorting = {
        dependencySort(objects, getOrder = () => 0, getId = value => value, getBefore = () => [], getAfter = () => []) {
            for (const callback of [getOrder, getId, getBefore, getAfter]) {
                if (typeof callback !== `function`)
                    throw new Error(`Sorting selectors must be functions.`);
            }

            const entries = [];
            const lookup = new Map();
            for (const value of objects) {
                const id = getId(value);
                if (lookup.has(id))
                    throw new Error(`Duplicate dependency ID: ${String(id)}.`);

                const order = getOrder(value);
                if (typeof order !== `string` && !Number.isFinite(order))
                    throw new Error(`Default order must be a finite number or string.`);

                if (entries.length !== 0 && typeof entries[0].order !== typeof order)
                    throw new Error(`Default order values must have the same type.`);

                const entry = { value, id, order, index: entries.length, before: new Set(getBefore(value) ?? []), after: new Set(getAfter(value) ?? []), outgoing: new Set(), remaining: 0 };
                entries.push(entry);
                lookup.set(id, entry);
            }

            const connect = (from, toId) => {
                const to = lookup.get(toId);
                if (to === undefined)
                    throw new Error(`Unknown dependency ID: ${String(toId)}.`);

                if (to === from)
                    throw new Error(`Self dependency: ${String(toId)}.`);

                if (!from.outgoing.has(to)) {
                    from.outgoing.add(to);
                    to.remaining++;
                }
            };
            for (const entry of entries) {
                for (const id of entry.before) {
                    connect(entry, id);
                }

                for (const id of entry.after) {
                    const source = lookup.get(id);
                    if (source === undefined)
                        throw new Error(`Unknown dependency ID: ${String(id)}.`);

                    connect(source, entry.id);
                }
            }

            //A heap retains the original tie order without repeatedly scanning blocked nodes.
            const less = (a, b) => a.order < b.order || (!(a.order > b.order) && a.index < b.index);
            const ready = [];
            const push = (entry) => {
                let index = ready.length;
                ready.push(entry);
                while (index > 0) {
                    const parent = (index - 1) >> 1;
                    if (!less(entry, ready[parent]))
                        break;

                    ready[index] = ready[parent];
                    index = parent;
                }

                ready[index] = entry;
            };
            const pop = () => {
                const first = ready[0];
                const last = ready.pop();
                if (ready.length === 0)
                    return first;

                let index = 0;
                while (index * 2 + 1 < ready.length) {
                    let child = index * 2 + 1;
                    if (child + 1 < ready.length && less(ready[child + 1], ready[child]))
                        child++;

                    if (!less(ready[child], last))
                        break;

                    ready[index] = ready[child];
                    index = child;
                }

                ready[index] = last;
                return first;
            };
            for (const entry of entries) {
                if (entry.remaining === 0)
                    push(entry);
            }

            const result = [];
            while (ready.length !== 0) {
                const entry = pop();
                result.push(entry.value);
                for (const next of entry.outgoing) {
                    next.remaining--;
                    if (next.remaining === 0)
                        push(next);
                }
            }

            if (result.length !== entries.length)
                throw new Error(`Circular dependency among: ${entries.filter(entry => entry.remaining > 0).map(entry => String(entry.id)).join(`, `)}.`);

            return result;
        }
    };

    const enumData = new WeakMap();
    const validateEnumName = (name) => {
        if (typeof name !== `string` || name.length === 0 || /\s/.test(name))
            throw new Error(`Enum names must be non-empty strings without whitespace.`);
    };

    let EnumEntry = class EnumEntry {
        constructor(id, name, parentEnum = null) {
            if (!Number.isSafeInteger(id) || id < 0)
                throw new Error(`Enum ID must be a non-negative safe integer.`);

            validateEnumName(name);
            this.id = id;
            this.name = name;
            this.parentEnum = parentEnum;
            Object.freeze(this);
        }
        valueOf() {
            return this.id;
        }
        toString() {
            return this.name;
        }
    };

    let Enum = class Enum {
        constructor(name, entries = []) {
            validateEnumName(name);
            Object.defineProperty(this, `name`, { value: name, enumerable: true });
            enumData.set(this, { entries: [], lookup: new Map(), finalized: false });
            this.add(entries);
        }
        get count() {
            return enumData.get(this).entries.length;
        }
        get isFinalized() {
            return enumData.get(this).finalized;
        }
        get entries() {
            return Object.freeze([...enumData.get(this).entries]);
        }
        get entryByNameLookup() {
            return Object.freeze(Object.assign(Object.create(null), Object.fromEntries(enumData.get(this).lookup)));
        }

        add = (names) => {
            const data = enumData.get(this);
            if (data.finalized)
                throw new Error(`Enum ${this.name} has been finalized.`);

            const values = typeof names === `string` ? [names] : [...names];
            const seen = new Set(data.lookup.keys());
            for (const name of values) {
                validateEnumName(name);
                if (seen.has(name))
                    throw new Error(`Duplicate enum entry: ${name}.`);

                seen.add(name);
            }

            const added = [];
            for (const name of values) {
                const entry = new EnumEntry(data.entries.length, name, this);
                data.entries.push(entry);
                data.lookup.set(name, entry);
                added.push(entry);
            }

            return typeof names === `string` ? added[0] : added;
        }
        get = (value) => {
            const entry = this.tryGet(value);
            if (entry === null)
                throw new Error(`Unknown ${this.name} entry: ${String(value)}.`);

            return entry;
        }
        tryGet = (value) => {
            const data = enumData.get(this);
            if (typeof value === `string`)
                return data.lookup.get(value) ?? null;

            if (Number.isSafeInteger(value) && value >= 0)
                return data.entries[value] ?? null;

            return null;
        }
        finalize = () => {
            enumData.get(this).finalized = true;
            return this;
        }
        createEntriesObj = () => {
            const result = Object.create(null);
            for (const entry of enumData.get(this).entries) {
                result[entry.name] = entry.id;
            }

            return Object.freeze(result);
        }
        [Symbol.iterator]() {
            return this.entries[Symbol.iterator]();
        }
    };

    //#region Numeric and string helpers

    const MathUtil = {
        clamp(value, minimum, maximum) {
            if (![value, minimum, maximum].every(Number.isFinite) || minimum > maximum)
                throw new Error(`Clamp requires finite values and minimum <= maximum.`);

            return Math.min(maximum, Math.max(minimum, value));
        },
        lerp(start, end, amount) {
            if (![start, end, amount].every(Number.isFinite))
                throw new Error(`Lerp requires finite numbers.`);

            return start * (1 - amount) + end * amount;
        },
        inverseLerp(start, end, value) {
            if (![start, end, value].every(Number.isFinite) || start === end)
                throw new Error(`Inverse lerp requires finite values and distinct bounds.`);

            return (value - start) / (end - start);
        },
        modulo(value, divisor) {
            if (!Number.isFinite(value) || !Number.isFinite(divisor) || divisor <= 0)
                throw new Error(`Modulo requires a finite value and positive divisor.`);

            return ((value % divisor) + divisor) % divisor;
        },
        nearlyEqual(a, b, tolerance = 1e-12) {
            if (!Number.isFinite(tolerance) || tolerance < 0)
                throw new Error(`Tolerance must be a non-negative finite number.`);

            return a === b || (Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= tolerance * Math.max(1, Math.abs(a), Math.abs(b)));
        }
    };

    const StringHelper = {
        removeTrailingZeros(value) {
            if (typeof value !== `string`)
                throw new Error(`Expected a string.`);

            return value.replace(/(\.\d*?[1-9])0+(?=[eE]|$)|\.0+(?=[eE]|$)/, `$1`);
        },
        formatNumber(value, decimals = 2, { scientific = false, trim = true } = {}) {
            if (typeof value !== `number`)
                throw new Error(`Expected a number.`);

            if (!Number.isInteger(decimals) || decimals < 0 || decimals > 100)
                throw new Error(`Decimal places must be an integer from 0 to 100.`);

            const result = scientific ? value.toExponential(decimals) : value.toFixed(decimals);
            return trim ? StringHelper.removeTrailingZeros(result) : result;
        },
        formatTime(seconds, decimals = 2) {
            if (!Number.isFinite(seconds) || seconds < 0)
                throw new Error(`Seconds must be a non-negative finite number.`);

            if (!Number.isInteger(decimals) || decimals < 0 || decimals > 10)
                throw new Error(`Decimal places must be an integer from 0 to 10.`);

            let remaining = Number(seconds.toFixed(decimals));
            const parts = [];
            for (const [unit, suffix] of [[86400, `days`], [3600, `hrs`], [60, `min`]]) {
                const amount = Math.floor(remaining / unit);
                if (amount > 0)
                    parts.push(`${amount} ${suffix}`);

                remaining %= unit;
            }

            if (remaining > 0 || parts.length === 0)
                parts.push(`${StringHelper.formatNumber(remaining, decimals)} sec`);

            return parts.join(`, `);
        },
        addSpaces(value, separator = ` `) {
            if (typeof value !== `string` || typeof separator !== `string`)
                throw new Error(`Expected strings.`);

            const separate = (match, left, right) => left + separator + right;
            return value.replace(/([A-Z]+)([A-Z][a-z])/g, separate).replace(/([a-z])([A-Z0-9])/g, separate);
        },
        hasWhitespace(value) {
            if (typeof value !== `string`)
                throw new Error(`Expected a string.`);

            return /\s/.test(value);
        },
        removeFileExtension(value) {
            if (typeof value !== `string`)
                throw new Error(`Expected a string.`);

            const slash = Math.max(value.lastIndexOf(`/`), value.lastIndexOf(`\\`));
            const dot = value.lastIndexOf(`.`);
            return dot > slash + 1 ? value.slice(0, dot) : value;
        }
    };

    //#endregion Numeric and string helpers

    //#region Explicit object utilities

    const ObjectUtil = {
        getFunctions(object, { includeOwn = true, includePrototype = true, climbPrototypes = true } = {}) {
            if (object === null || (typeof object !== `object` && typeof object !== `function`))
                throw new Error(`Expected an object.`);

            const result = new Map();
            const seen = new Set();
            let target = object;
            let own = true;
            while (target !== null && target !== Object.prototype) {
                //Objects may come from a different window or VM, with a different Object.prototype.
                if (!own && Object.getPrototypeOf(target) === null && Object.getOwnPropertyDescriptor(target, `constructor`)?.value?.name === `Object`)
                    break;

                for (const key of Reflect.ownKeys(target)) {
                    if (key === `constructor` || seen.has(key))
                        continue;

                    seen.add(key);
                    const descriptor = Object.getOwnPropertyDescriptor(target, key);
                    if ((own ? includeOwn : includePrototype) && typeof descriptor.value === `function`)
                        result.set(key, descriptor.value);
                }

                if ((!own && !climbPrototypes) || !includePrototype)
                    break;

                own = false;
                target = Object.getPrototypeOf(target);
            }

            return result;
        },
        bindAll(object, climbPrototypes = true) {
            const methods = ObjectUtil.getFunctions(object, { includeOwn: false, climbPrototypes });
            ObjectUtil._defineMethods(object, methods, object, true);
            return object;
        },
        forwardMethodsFrom(target, source, { overwrite = false } = {}) {
            const methods = ObjectUtil.getFunctions(source);
            ObjectUtil._defineMethods(target, methods, source, overwrite);
            return target;
        },
        _defineMethods(target, methods, receiver, overwrite) {
            if (target === null || (typeof target !== `object` && typeof target !== `function`))
                throw new Error(`Expected a target object.`);

            //Validate the entire operation before forwarding any method.
            for (const key of methods.keys()) {
                if (!overwrite && key in target)
                    throw new Error(`Target already has property ${String(key)}.`);

                const descriptor = Object.getOwnPropertyDescriptor(target, key);
                if ((descriptor === undefined && !Object.isExtensible(target)) || (descriptor !== undefined && !descriptor.configurable))
                    throw new Error(`Cannot define target method ${String(key)}.`);
            }

            for (const [key, method] of methods) {
                Object.defineProperty(target, key, { value: method.bind(receiver), writable: true, configurable: true, enumerable: false });
            }
        },
        isSimpleType(value) {
            return value === null || [`undefined`, `string`, `number`, `bigint`, `boolean`, `symbol`].includes(typeof value);
        },
        getTypeName(value) {
            if (value === null)
                return `null`;

            return typeof value === `object` ? value.constructor?.name ?? `object` : typeof value;
        }
    };

    //#endregion Explicit object utilities

    const schedulingNow = () => globalThis.performance?.now() ?? Date.now();
    const assertSchedulingMutation = () => {
        if (currentCalculation !== null)
            throw new Error(`Cannot change scheduling or input during a calculation.`);
    };
    const throwSchedulingErrors = (errors, message) => {
        if (errors.length === 1)
            throw errors[0];

        if (errors.length > 1)
            throw new AggregateError(errors, message);
    };

    let TaskScheduler = class TaskScheduler {
        //#region Construction and task ownership

        constructor({ now = schedulingNow, priorityMode = `fair`, maxSteps = 10000 } = {}) {
            if (typeof now !== `function`)
                throw new Error(`Clock must be a function.`);

            if (priorityMode !== `fair` && priorityMode !== `strict`)
                throw new Error(`Priority mode must be fair or strict.`);

            if (!Number.isSafeInteger(maxSteps) || maxSteps < 1)
                throw new Error(`Maximum steps must be a positive safe integer.`);

            this._now = now;
            this._priorityMode = priorityMode;
            this._maxSteps = maxSteps;
            this._queues = new Map();
            this._priorities = [];
            this._lastPriority = Infinity;
            this._records = new Set();
            this._running = false;
            this._disposed = false;
        }
        get hasTasks() {
            return this._records.size !== 0;
        }
        get count() {
            return this._records.size;
        }
        get isDisposed() {
            return this._disposed;
        }
        add = (priority, task) => {
            assertSchedulingMutation();
            if (this._disposed)
                throw new Error(`Task scheduler has been disposed.`);

            if (!Number.isSafeInteger(priority) || priority < 0)
                throw new Error(`Task priority must be a non-negative safe integer.`);

            this._validateTask(task);
            const record = { priority, task, status: `pending`, result: undefined, error: null, node: null, executing: false };
            const handle = Object.freeze({
                get status() { return record.status; },
                get result() { return record.result; },
                get error() { return record.error; },
                cancel: () => this._cancel(record),
                dispose: () => this._cancel(record)
            });
            this._records.add(record);
            this._enqueue(record);
            return handle;
        }
        schedule = (task, { priority = 0 } = {}) => this.add(priority, task);
        clear = () => {
            assertSchedulingMutation();
            const errors = [];
            for (const record of [...this._records]) {
                try {
                    this._cancel(record);
                }
                catch (error) {
                    errors.push(error);
                }
            }

            throwSchedulingErrors(errors, `Task cancellation failed.`);
        }
        dispose = () => {
            assertSchedulingMutation();
            if (this._disposed)
                return;

            this._disposed = true;
            this.clear();
        }

        //#endregion Construction and task ownership

        //#region Cooperative execution

        runFor = (milliseconds, options) => {
            assertSchedulingMutation();
            if (!Number.isFinite(milliseconds) || milliseconds < 0)
                throw new Error(`Time budget must be a non-negative finite number.`);

            return this.runUntil(this._readNow() + milliseconds, options);
        }
        doTasks = (deadline) => {
            this.runUntil(deadline);
            return this.hasTasks;
        }
        runUntil = (deadline, { maxSteps = this._maxSteps } = {}) => {
            assertSchedulingMutation();
            if (this._disposed)
                throw new Error(`Task scheduler has been disposed.`);

            if (this._running)
                throw new Error(`Cannot recursively run a task scheduler.`);

            if (typeof deadline !== `number` || Number.isNaN(deadline))
                throw new Error(`Deadline must be a number.`);

            if (!Number.isSafeInteger(maxSteps) || maxSteps < 1)
                throw new Error(`Maximum steps must be a positive safe integer.`);

            let steps = 0;
            let completed = 0;
            const errors = [];
            this._running = true;
            try {
                while (this.hasTasks && steps < maxSteps && this._readNow() < deadline) {
                    const record = this._takeNext();
                    record.executing = true;
                    record.status = `running`;
                    steps++;
                    try {
                        let finished = false;
                        let result;
                        if (typeof record.task === `function`) {
                            result = record.task();
                            if (result !== null && typeof result === `object` && typeof result.next === `function`) {
                                this._validateTask(result);
                                record.task = result;
                            }
                            else {
                                if (result !== null && result !== undefined && typeof result.then === `function`)
                                    throw new Error(`Tasks must be synchronous; promises are not supported.`);

                                finished = true;
                            }
                        }
                        else {
                            const next = record.task.next();
                            if (next === null || typeof next !== `object` || typeof next.then === `function`)
                                throw new Error(`A task iterator must return a synchronous iterator result.`);

                            finished = Boolean(next.done);
                            result = next.value;
                        }

                        if (record.status === `cancelled`) {
                            this._close(record);
                        }
                        else if (finished) {
                            record.status = `completed`;
                            record.result = result;
                            record.task = null;
                            this._records.delete(record);
                            completed++;
                        }
                        else {
                            record.status = `pending`;
                            this._enqueue(record);
                        }
                    }
                    catch (error) {
                        record.error = error;
                        record.status = record.status === `cancelled` ? `cancelled` : `failed`;
                        this._records.delete(record);
                        errors.push(error);
                        try {
                            this._close(record);
                        }
                        catch (closeError) {
                            errors.push(closeError);
                        }
                    }
                    finally {
                        record.executing = false;
                    }
                }
            }
            finally {
                this._running = false;
            }

            throwSchedulingErrors(errors, `Scheduled tasks failed.`);
            return { steps, completed, pending: this.count };
        }

        //#endregion Cooperative execution

        //#region Internal queues

        _validateTask(task) {
            if (typeof task !== `function` && (task === null || typeof task !== `object` || typeof task.next !== `function`))
                throw new Error(`Task must be a function or synchronous iterator.`);

            if (task[Symbol.asyncIterator] !== undefined || task.constructor?.name === `AsyncFunction` || task.constructor?.name === `AsyncGeneratorFunction`)
                throw new Error(`Tasks must be synchronous.`);
        }
        _readNow() {
            const value = this._now();
            if (!Number.isFinite(value))
                throw new Error(`Clock must return a finite millisecond timestamp.`);

            return value;
        }
        _enqueue(record) {
            let queue = this._queues.get(record.priority);
            if (queue === undefined) {
                queue = new Deque();
                this._queues.set(record.priority, queue);
                const index = this._priorities.findIndex(priority => priority > record.priority);
                this._priorities.splice(index < 0 ? this._priorities.length : index, 0, record.priority);
            }

            record.node = queue.add(record);
        }
        _takeNext() {
            let index = 0;
            if (this._priorityMode === `fair`) {
                const next = this._priorities.findIndex(priority => priority > this._lastPriority);
                index = next < 0 ? 0 : next;
            }

            const priority = this._priorities[index];
            this._lastPriority = priority;
            const queue = this._queues.get(priority);
            const record = queue.popFirst();
            record.node = null;
            this._removeEmptyQueue(priority, queue);
            return record;
        }
        _removeEmptyQueue(priority, queue) {
            if (queue.isEmpty) {
                this._queues.delete(priority);
                this._priorities.splice(this._priorities.indexOf(priority), 1);
            }
        }
        _cancel(record) {
            assertSchedulingMutation();
            if (!this._records.has(record))
                return false;

            record.status = `cancelled`;
            this._records.delete(record);
            if (record.node !== null) {
                const queue = this._queues.get(record.priority);
                queue.removeNode(record.node);
                record.node = null;
                this._removeEmptyQueue(record.priority, queue);
            }

            if (!record.executing)
                this._close(record);

            return true;
        }
        _close(record) {
            const task = record.task;
            record.task = null;
            if (task !== null && typeof task !== `function` && typeof task.return === `function`)
                task.return();
        }

        //#endregion Internal queues
    };

    let Clock = class Clock {
        //#region Construction and state

        constructor({ now = schedulingNow, speed = 1, maxDelta = 250 } = {}) {
            if (typeof now !== `function`)
                throw new Error(`Clock source must be a function.`);

            if (!Number.isFinite(speed) || speed < 0)
                throw new Error(`Clock speed must be a non-negative finite number.`);

            if (typeof maxDelta !== `number` || Number.isNaN(maxDelta) || maxDelta < 0)
                throw new Error(`Maximum delta must be non-negative.`);

            this._now = now;
            this._speed = speed;
            this._maxDelta = maxDelta;
            this._running = false;
            this._lastNow = null;
            this._time = 0;
            this._delta = 0;
            this._realDelta = 0;
            this._pauseCount = 0;
            this._droppedTime = 0;
            this._visibilityBindings = new Set();
            this._disposed = false;
            this.onReturnFromHidden = new Actions.Event(`Clock returned from hidden`);
        }
        get running() {
            return this._running;
        }
        get paused() {
            return this._pauseCount > 0;
        }
        get time() {
            return this._time;
        }
        get delta() {
            return this._delta;
        }
        get realDelta() {
            return this._realDelta;
        }
        get droppedTime() {
            return this._droppedTime;
        }
        get speed() {
            return this._speed;
        }
        set speed(value) {
            this._assertLive();
            if (!Number.isFinite(value) || value < 0)
                throw new Error(`Clock speed must be a non-negative finite number.`);

            if (this._running)
                this.tick();

            this._speed = value;
        }

        //#endregion Construction and state

        //#region Explicit time advancement

        start = () => {
            this._assertLive();
            if (this._running)
                return false;

            this._lastNow = this._readNow();
            this._delta = 0;
            this._realDelta = 0;
            this._running = true;
            return true;
        }
        stop = () => {
            assertSchedulingMutation();
            if (!this._running)
                return false;

            try {
                this.tick();
            }
            finally {
                this._running = false;
                this._lastNow = null;
                this._delta = 0;
                this._realDelta = 0;
            }

            return true;
        }
        reset = (time = 0) => {
            this._assertLive();
            if (!Number.isFinite(time) || time < 0)
                throw new Error(`Clock time must be a non-negative finite number.`);

            const now = this._running ? this._readNow() : null;
            this._time = time;
            this._delta = 0;
            this._realDelta = 0;
            this._droppedTime = 0;
            this._lastNow = now;
        }
        tick = (now) => {
            this._assertLive();
            if (now === undefined)
                now = this._readNow();

            if (!Number.isFinite(now))
                throw new Error(`Clock timestamp must be finite.`);

            if (!this._running)
                return { time: this._time, delta: 0, realDelta: 0, droppedTime: 0 };

            if (now < this._lastNow)
                throw new Error(`Clock source moved backwards.`);

            const realDelta = now - this._lastNow;
            const activeDelta = this.paused ? 0 : Math.min(realDelta, this._maxDelta);
            const droppedTime = this.paused ? 0 : realDelta - activeDelta;
            const delta = activeDelta * this._speed;
            if (!Number.isFinite(this._time + delta))
                throw new Error(`Clock time exceeded the numeric range.`);

            this._lastNow = now;
            this._delta = delta;
            this._realDelta = realDelta;
            this._time += delta;
            this._droppedTime += droppedTime;
            return { time: this._time, delta, realDelta, droppedTime };
        }
        pause = () => {
            this._assertLive();
            if (this._running)
                this.tick();

            this._pauseCount++;
            let resumed = false;
            return () => {
                assertSchedulingMutation();
                if (resumed)
                    return false;

                if (this._running)
                    this.tick();

                resumed = true;
                this._pauseCount--;
                return true;
            };
        }

        //#endregion Explicit time advancement

        //#region Optional browser lifetime

        attachVisibility = (target) => {
            this._assertLive();
            if (typeof target?.addEventListener !== `function` || typeof target?.removeEventListener !== `function`)
                throw new Error(`Visibility target must support event listeners.`);

            let resume = null;
            let hiddenAt = null;
            let disposed = false;
            const changed = () => {
                if (target.hidden) {
                    if (resume === null) {
                        hiddenAt = this._readNow();
                        resume = this.pause();
                    }
                }
                else if (resume !== null) {
                    const hiddenTime = Math.max(0, this._readNow() - hiddenAt);
                    const release = resume;
                    resume = null;
                    hiddenAt = null;
                    release();
                    this.onReturnFromHidden.call(hiddenTime);
                }
            };
            const dispose = () => {
                assertSchedulingMutation();
                if (disposed)
                    return;

                disposed = true;
                target.removeEventListener(`visibilitychange`, changed);
                this._visibilityBindings.delete(dispose);
                if (resume !== null) {
                    const release = resume;
                    resume = null;
                    release();
                }
            };
            dispose.dispose = dispose;
            target.addEventListener(`visibilitychange`, changed);
            this._visibilityBindings.add(dispose);
            try {
                changed();
            }
            catch (error) {
                dispose();
                throw error;
            }

            return dispose;
        }
        dispose = () => {
            assertSchedulingMutation();
            if (this._disposed)
                return;

            const errors = [];
            try {
                this.stop();
            }
            catch (error) {
                errors.push(error);
            }

            for (const dispose of [...this._visibilityBindings]) {
                try {
                    dispose();
                }
                catch (error) {
                    errors.push(error);
                }
            }

            this.onReturnFromHidden.clear();
            this._disposed = true;
            throwSchedulingErrors(errors, `Clock disposal failed.`);
        }
        _readNow() {
            const value = this._now();
            if (!Number.isFinite(value))
                throw new Error(`Clock source must return a finite millisecond timestamp.`);

            return value;
        }
        _assertLive() {
            assertSchedulingMutation();
            if (this._disposed)
                throw new Error(`Clock has been disposed.`);
        }

        //#endregion Optional browser lifetime
    };

    let FixedRateController = class FixedRateController {
        constructor(update, updatesPerSecond, { now = schedulingNow, maxCatchUpSteps = 5, catchUp = `drop` } = {}) {
            if (typeof update !== `function` || typeof now !== `function`)
                throw new Error(`Update and clock must be functions.`);

            if (!Number.isFinite(updatesPerSecond) || updatesPerSecond <= 0 || !Number.isFinite(1000 / updatesPerSecond))
                throw new Error(`Updates per second must be a positive finite rate.`);

            if (!Number.isSafeInteger(maxCatchUpSteps) || maxCatchUpSteps < 1)
                throw new Error(`Maximum catch-up steps must be a positive safe integer.`);

            if (catchUp !== `drop` && catchUp !== `retain`)
                throw new Error(`Catch-up policy must be drop or retain.`);

            this._update = update;
            this._now = now;
            this._step = 1000 / updatesPerSecond;
            this._maxSteps = maxCatchUpSteps;
            this._catchUp = catchUp;
            this._pendingTime = 0;
            this._queuedTime = 0;
            this._gameTime = 0;
            this._totalUpdates = 0;
            this._droppedTime = 0;
            this._updating = false;
        }
        get gameTime() {
            return this._gameTime;
        }
        get totalUpdates() {
            return this._totalUpdates;
        }
        get pendingTime() {
            return this._pendingTime + this._queuedTime;
        }
        get droppedTime() {
            return this._droppedTime;
        }
        get deltaTime() {
            return this._step;
        }

        //Explicit fast-forward work is retained; the catch-up policy only trims real deltas.
        queueTime = (milliseconds) => {
            assertSchedulingMutation();
            if (!Number.isFinite(milliseconds) || milliseconds < 0 || this.pendingTime + milliseconds > Number.MAX_SAFE_INTEGER)
                throw new Error(`Queued time must remain within the non-negative safe numeric range.`);

            this._queuedTime += milliseconds;
        }
        addMaxSpeedSeconds = (seconds) => {
            if (!Number.isFinite(seconds) || seconds < 0)
                throw new Error(`Seconds must be a non-negative finite number.`);

            const accepted = Math.min(seconds, (Number.MAX_SAFE_INTEGER - this.pendingTime) / 1000);
            this.queueTime(accepted * 1000);
            return seconds - accepted;
        }
        update = (delta, deadline = Infinity, { maxSteps = this._maxSteps } = {}) => {
            assertSchedulingMutation();
            if (this._updating)
                throw new Error(`Cannot recursively update a fixed-rate controller.`);

            if (!Number.isFinite(delta) || delta < 0 || delta + this.pendingTime > Number.MAX_SAFE_INTEGER)
                throw new Error(`Delta must remain within the non-negative safe numeric range.`);

            if (typeof deadline !== `number` || Number.isNaN(deadline))
                throw new Error(`Deadline must be a number.`);

            if (!Number.isSafeInteger(maxSteps) || maxSteps < 1)
                throw new Error(`Maximum steps must be a positive safe integer.`);

            this._pendingTime += delta;
            if (this._catchUp === `drop`) {
                const excessSteps = Math.max(0, Math.floor(this._pendingTime / this._step) - maxSteps);
                const droppedTime = excessSteps * this._step;
                this._pendingTime -= droppedTime;
                this._droppedTime += droppedTime;
            }

            let updates = 0;
            this._updating = true;
            try {
                while (this.pendingTime + this._step * 1e-12 >= this._step && updates < maxSteps) {
                    const now = this._now();
                    if (!Number.isFinite(now))
                        throw new Error(`Clock must return a finite millisecond timestamp.`);

                    if (now >= deadline)
                        break;

                    //Consume before calling application code so a failing tick is not replayed.
                    const normalTime = Math.min(this._pendingTime, this._step);
                    this._pendingTime -= normalTime;
                    this._queuedTime = Math.max(0, this._queuedTime - (this._step - normalTime));
                    this._gameTime += this._step;
                    this._totalUpdates++;
                    updates++;
                    const result = this._update(this._step, deadline);
                    if (result !== null && result !== undefined && typeof result.then === `function`)
                        throw new Error(`Fixed-rate updates must be synchronous.`);
                }
            }
            finally {
                this._updating = false;
            }

            return { updates, pendingTime: this.pendingTime, droppedTime: this._droppedTime };
        }
        reset = () => {
            assertSchedulingMutation();
            if (this._updating)
                throw new Error(`Cannot reset during an update.`);

            this._pendingTime = 0;
            this._queuedTime = 0;
            this._gameTime = 0;
            this._totalUpdates = 0;
            this._droppedTime = 0;
        }
    };

    let DrawingController = class DrawingController {
        constructor(draw) {
            if (typeof draw !== `function`)
                throw new Error(`Draw must be a function.`);

            this._draw = draw;
            this._time = 0;
        }
        get drawTime() {
            return this._time;
        }
        update = (time) => {
            assertSchedulingMutation();
            if (!Number.isFinite(time) || time < this._time)
                throw new Error(`Draw time must be finite and cannot move backwards.`);

            const delta = time - this._time;
            this._time = time;
            return this._draw(time, delta);
        }
        reset = (time = 0) => {
            assertSchedulingMutation();
            if (!Number.isFinite(time) || time < 0)
                throw new Error(`Draw time must be non-negative and finite.`);

            this._time = time;
        }
    };

    let FrameLoop = class FrameLoop {
        constructor(update, { clock = new Clock(), requestFrame = null, cancelFrame = null, onError = null } = {}) {
            if (typeof update !== `function`)
                throw new Error(`Frame update must be a function.`);

            if (!(clock instanceof Clock))
                throw new Error(`Frame loop requires a Clock.`);

            if ((requestFrame === null) !== (cancelFrame === null))
                throw new Error(`Supply both frame request and cancellation functions.`);

            if (requestFrame !== null && (typeof requestFrame !== `function` || typeof cancelFrame !== `function`))
                throw new Error(`Frame request and cancellation must be functions.`);

            if (onError !== null && typeof onError !== `function`)
                throw new Error(`Error handler must be a function.`);

            this.clock = clock;
            this._update = update;
            this._requestFrame = requestFrame ?? (callback => {
                if (typeof globalThis.requestAnimationFrame !== `function`)
                    throw new Error(`requestAnimationFrame is unavailable; supply a frame adapter.`);

                return globalThis.requestAnimationFrame(callback);
            });
            this._cancelFrame = cancelFrame ?? (id => globalThis.cancelAnimationFrame(id));
            this._onError = onError;
            this._running = false;
            this._pending = null;
            this._disposed = false;
            this._generation = 0;
            this._frameCallback = null;
        }
        get running() {
            return this._running;
        }
        start = () => {
            assertSchedulingMutation();
            if (this._disposed)
                throw new Error(`Frame loop has been disposed.`);

            if (this._running)
                return false;

            this.clock.start();
            this._running = true;
            const generation = ++this._generation;
            this._frameCallback = () => this._frame(generation);
            try {
                this._pending = this._requestFrame(this._frameCallback);
            }
            catch (error) {
                throw this._stopAfterError(error);
            }

            return true;
        }
        stop = () => {
            assertSchedulingMutation();
            if (!this._running)
                return false;

            this._running = false;
            this._generation++;
            const pending = this._pending;
            this._pending = null;
            const errors = [];
            if (pending !== null) {
                try {
                    this._cancelFrame(pending);
                }
                catch (error) {
                    errors.push(error);
                }
            }

            try {
                this.clock.stop();
            }
            catch (error) {
                errors.push(error);
            }

            throwSchedulingErrors(errors, `Frame loop could not stop cleanly.`);
            return true;
        }
        dispose = () => {
            assertSchedulingMutation();
            if (this._disposed)
                return;

            this._disposed = true;
            this.stop();
        }
        _frame(generation) {
            if (!this._running || generation !== this._generation)
                return;

            this._pending = null;
            try {
                const frame = this.clock.tick();
                const result = this._update(frame);
                if (result !== null && result !== undefined && typeof result.then === `function`)
                    throw new Error(`Frame updates must be synchronous.`);

                if (this._running && generation === this._generation)
                    this._pending = this._requestFrame(this._frameCallback);
            }
            catch (error) {
                const failure = this._stopAfterError(error);
                if (this._onError === null) {
                    throw failure;
                }
                else {
                    this._onError(failure);
                }
            }
        }
        _stopAfterError(error) {
            try {
                this.stop();
            }
            catch (stopError) {
                return new AggregateError([error, stopError], `Frame update and cleanup failed.`);
            }

            return error;
        }
    };

    let Keybindings = class Keybindings {
        //#region Explicit listener lifetime

        constructor(target, { useCode = false, ignoreInputs = true, blurTarget = null } = {}) {
            assertSchedulingMutation();
            if (typeof target?.addEventListener !== `function` || typeof target?.removeEventListener !== `function`)
                throw new Error(`Keyboard target must support event listeners.`);

            if (typeof useCode !== `boolean` || typeof ignoreInputs !== `boolean`)
                throw new Error(`Keyboard options must be booleans.`);

            const resolvedBlurTarget = blurTarget ?? target.ownerDocument?.defaultView ?? target.defaultView ?? target;
            if (typeof resolvedBlurTarget.addEventListener !== `function` || typeof resolvedBlurTarget.removeEventListener !== `function`)
                throw new Error(`Blur target must support event listeners.`);

            this._target = target;
            this._blurTarget = resolvedBlurTarget;
            this._useCode = useCode;
            this._ignoreInputs = ignoreInputs;
            this._enabled = true;
            this._disposed = false;
            this._down = new Set();
            this._pressed = new Set();
            this._physicalKeys = new Map();
            this._actions = { press: new Map(), down: new Map(), up: new Map() };
            target.addEventListener(`keydown`, this._onKeyDown);
            target.addEventListener(`keyup`, this._onKeyUp);
            resolvedBlurTarget.addEventListener(`blur`, this.clear);
            target.addEventListener(`focusout`, this._onFocusOut);
        }
        get enabled() {
            return this._enabled;
        }
        set enabled(value) {
            this._assertLive();
            if (typeof value !== `boolean`)
                throw new Error(`Enabled must be a boolean.`);

            this._enabled = value;
            if (!value)
                this.clear();
        }
        get pressedKeys() {
            return new Set(this._pressed);
        }
        get heldKeys() {
            return new Set(this._down);
        }
        clear = () => {
            assertSchedulingMutation();
            this._down.clear();
            this._pressed.clear();
            this._physicalKeys.clear();
        }
        dispose = () => {
            assertSchedulingMutation();
            if (this._disposed)
                return;

            this._disposed = true;
            this._target.removeEventListener(`keydown`, this._onKeyDown);
            this._target.removeEventListener(`keyup`, this._onKeyUp);
            this._target.removeEventListener(`focusout`, this._onFocusOut);
            this._blurTarget.removeEventListener(`blur`, this.clear);
            this.clear();
            for (const phase of Object.values(this._actions)) {
                for (const event of phase.values()) {
                    event.clear();
                }

                phase.clear();
            }
        }
        destroy = () => this.dispose();

        //#endregion Explicit listener lifetime

        //#region Registration and polling

        onPress = (key, callback, options) => this._register(`press`, key, callback, options);
        onDown = (key, callback, options) => this._register(`down`, key, callback, options);
        onUp = (key, callback, options) => this._register(`up`, key, callback, options);
        registerKeyPress = (key, callback, options) => this.onPress(key, callback, options);
        registerKeyDown = (key, callback, options) => this.onDown(key, callback, options);
        registerKeyUp = (key, callback, options) => this.onUp(key, callback, options);
        held = (...keys) => keys.some(key => this._down.has(key));
        consume = (...keys) => {
            assertSchedulingMutation();
            for (const key of keys) {
                if (this._pressed.delete(key))
                    return true;
            }

            return false;
        }
        endFrame = () => {
            assertSchedulingMutation();
            this._pressed.clear();
        }

        _register(phase, key, callback, { ctrl = false, alt = false, shift = false, meta = false, exactModifiers = false, repeat = true, allowInInput = false, preventDefault = false, stopPropagation = false } = {}) {
            this._assertLive();
            if (typeof key !== `string` || key.length === 0)
                throw new Error(`Key must be a non-empty string.`);

            if (typeof callback !== `function`)
                throw new Error(`Keyboard callback must be a function.`);

            for (const option of [ctrl, alt, shift, meta, exactModifiers, repeat, allowInInput, preventDefault, stopPropagation]) {
                if (typeof option !== `boolean`)
                    throw new Error(`Keyboard binding options must be booleans.`);
            }

            let actions = this._actions[phase].get(key);
            if (actions === undefined) {
                actions = new Actions.Event(`Keyboard ${phase} ${key}`);
                this._actions[phase].set(key, actions);
            }

            const remove = actions.add(event => {
                if (!this._enabled || this._disposed || (!repeat && event.repeat) || (this._isInput(event) && !allowInInput && this._ignoreInputs))
                    return;

                for (const [required, actual] of [[ctrl, !!event.ctrlKey], [alt, !!event.altKey], [shift, !!event.shiftKey], [meta, !!event.metaKey]]) {
                    if (required ? !actual : exactModifiers && actual)
                        return;
                }

                if (preventDefault)
                    event.preventDefault();

                if (stopPropagation)
                    event.stopPropagation();

                callback(event);
            });
            const dispose = () => {
                const removed = remove();
                if (actions.size === 0 && this._actions[phase].get(key) === actions)
                    this._actions[phase].delete(key);

                return removed;
            };
            dispose.dispose = dispose;
            return dispose;
        }

        //#endregion Registration and polling

        //#region Native event boundaries

        _onKeyDown = (event) => {
            assertSchedulingMutation();
            if (!this._enabled || this._disposed || event.isComposing)
                return;

            const key = this._useCode ? event.code : event.key;
            if (typeof key !== `string` || key.length === 0)
                return;

            const physicalKey = event.code || key;
            const first = !this._physicalKeys.has(physicalKey) && !event.repeat;
            if (!this._ignoreInputs || !this._isInput(event)) {
                this._physicalKeys.set(physicalKey, key);
                this._down.add(key);
                if (first)
                    this._pressed.add(key);
            }

            const errors = [];
            for (const phase of first ? [`down`, `press`] : [`down`]) {
                try {
                    this._actions[phase].get(key)?.call(event);
                }
                catch (error) {
                    errors.push(error);
                }
            }

            throwSchedulingErrors(errors, `Keyboard callbacks failed.`);
        }
        _onKeyUp = (event) => {
            assertSchedulingMutation();
            if (this._disposed)
                return;

            const currentKey = this._useCode ? event.code : event.key;
            const physicalKey = event.code || currentKey;
            const heldKey = this._physicalKeys.get(physicalKey);
            this._physicalKeys.delete(physicalKey);
            if (heldKey !== undefined && ![...this._physicalKeys.values()].includes(heldKey))
                this._down.delete(heldKey);

            if (this._enabled && !event.isComposing)
                this._actions.up.get(heldKey ?? currentKey)?.call(event);
        }
        _onFocusOut = (event) => {
            const next = event.relatedTarget;
            if (next === null || next === undefined || (this._ignoreInputs && this._isInput({ target: next })) || typeof this._target.contains !== `function` || !this._target.contains(next))
                this.clear();
        }
        _isInput(event) {
            const path = typeof event.composedPath === `function` ? event.composedPath() : [event.target];
            return path.some(target => target?.isContentEditable || [`INPUT`, `TEXTAREA`, `SELECT`].includes(target?.tagName));
        }
        _assertLive() {
            assertSchedulingMutation();
            if (this._disposed)
                throw new Error(`Keybindings have been disposed.`);
        }

        //#endregion Native event boundaries
    };

    const assertUIMutationAllowed = () => {
        if (currentCalculation !== null)
            throw new Error(`Cannot mutate UI during a calculation.`);

        assertOutsideStateTransaction(`UI mutation`);
    };

    let RenderScheduler = class RenderScheduler {
        constructor({ requestFrame = globalThis.requestAnimationFrame?.bind(globalThis), cancelFrame = globalThis.cancelAnimationFrame?.bind(globalThis), auto = true, onError = null } = {}) {
            if (requestFrame !== undefined && typeof requestFrame !== `function`)
                throw new Error(`requestFrame must be a function.`);

            if (cancelFrame !== undefined && typeof cancelFrame !== `function`)
                throw new Error(`cancelFrame must be a function.`);

            if (onError !== null && typeof onError !== `function`)
                throw new Error(`onError must be a function.`);

            this._requestFrame = requestFrame;
            this._cancelFrame = cancelFrame;
            this._auto = auto;
            this._onError = onError;
            this._queues = [new Set(), new Set(), new Set(), new Set()];
            this._running = null;
            this._frame = null;
            this._flushing = false;
            this._disposed = false;
        }

        //#region Work queues

        visibility = (callback) => this._enqueue(0, callback);
        measure = (callback) => this._enqueue(1, callback);
        write = (callback) => this._enqueue(2, callback);
        afterFlush = (callback) => this._enqueue(3, callback);
        _enqueue(index, callback) {
            assertUIMutationAllowed();
            if (this._disposed)
                throw new Error(`RenderScheduler is disposed.`);

            if (typeof callback !== `function`)
                throw new Error(`Render job must be a function.`);

            this._queues[index].add(callback);
            this._request();
            return callback;
        }
        cancel = (callback) => {
            assertUIMutationAllowed();
            for (const queue of this._queues) {
                queue.delete(callback);
            }

            this._running?.delete(callback);
            if (!this.hasPendingWork && this._frame !== null) {
                this._cancelFrame?.(this._frame);
                this._frame = null;
            }
        }
        get hasPendingWork() {
            return this._queues.some(queue => queue.size !== 0);
        }
        _request() {
            if (!this._auto || !this._requestFrame || this._frame !== null || this._flushing || !this.hasPendingWork)
                return;

            this._frame = this._requestFrame(this._onFrame);
        }
        _onFrame = () => {
            this._frame = null;
            if (this._disposed)
                return;

            try {
                this.flush();
            }
            catch (error) {
                if (this._onError === null)
                    throw error;

                this._onError(error);
            }
        }

        //#endregion Work queues

        //#region Delivery and lifetime

        flush = () => {
            assertUIMutationAllowed();
            if (this._disposed)
                throw new Error(`RenderScheduler is disposed.`);

            if (this._flushing)
                throw new Error(`RenderScheduler.flush cannot be nested.`);

            if (this._frame !== null) {
                this._cancelFrame?.(this._frame);
                this._frame = null;
            }

            const errors = [];
            this._flushing = true;
            try {
                //One snapshot per phase bounds a frame. A job queued back into its own
                //phase waits for the next frame instead of draining forever.
                for (let index = 0; index < this._queues.length; index++) {
                    const jobs = this._queues[index];
                    this._queues[index] = new Set();
                    this._running = jobs;
                    for (const callback of jobs) {
                        jobs.delete(callback);
                        if (this._disposed)
                            break;

                        try {
                            callback();
                        }
                        catch (error) {
                            errors.push(error);
                        }
                    }
                }
            }
            finally {
                this._running = null;
                this._flushing = false;
                this._request();
            }

            if (errors.length === 1)
                throw errors[0];

            if (errors.length > 1)
                throw new AggregateError(errors, `Multiple UI jobs failed.`);
        }
        dispose = () => {
            assertUIMutationAllowed();
            if (this._disposed)
                return;

            this._disposed = true;
            if (this._frame !== null)
                this._cancelFrame?.(this._frame);

            this._frame = null;
            for (const queue of this._queues) {
                queue.clear();
            }

            this._running?.clear();
        }

        //#endregion Delivery and lifetime
    }

    const uiCalculation = value => {
        if (value instanceof VariableBase)
            return () => value.value;

        if (typeof value === `function`)
            return value;

        return () => value;
    };
    const uiNumberCalculation = (value, nonNegative = false) => {
        if (!(value instanceof VariableBase) && typeof value !== `function` && (typeof value !== `number` || !Number.isFinite(value) || (nonNegative && value < 0)))
            throw new Error(`Geometry requires finite${nonNegative ? ` non-negative` : ``} numbers.`);

        const calculate = uiCalculation(value);
        return () => {
            const result = calculate();
            if (typeof result !== `number` || !Number.isFinite(result) || (nonNegative && result < 0))
                throw new Error(`Geometry requires finite${nonNegative ? ` non-negative` : ``} numbers.`);

            return result;
        };
    };

    let DynamicRectangle = class DynamicRectangle {
        constructor(name, { left = 0, top = 0, width = 0, height = 0 } = {}) {
            this.leftVariable = new NumberDependentVariable(`${name}Left`, uiNumberCalculation(left));
            this.topVariable = new NumberDependentVariable(`${name}Top`, uiNumberCalculation(top));
            this.widthVariable = new NumberDependentVariable(`${name}Width`, uiNumberCalculation(width, true));
            this.heightVariable = new NumberDependentVariable(`${name}Height`, uiNumberCalculation(height, true));
            this.rightVariable = new NumberDependentVariable(`${name}Right`, () => this.left + this.width);
            this.bottomVariable = new NumberDependentVariable(`${name}Bottom`, () => this.top + this.height);
        }

        get left() {
            return this.leftVariable.value;
        }
        get top() {
            return this.topVariable.value;
        }
        get width() {
            return this.widthVariable.value;
        }
        get height() {
            return this.heightVariable.value;
        }
        get right() {
            return this.rightVariable.value;
        }
        get bottom() {
            return this.bottomVariable.value;
        }

        replaceLeft = value => this.leftVariable.replaceCalculation(uiNumberCalculation(value));
        replaceTop = value => this.topVariable.replaceCalculation(uiNumberCalculation(value));
        replaceWidth = value => this.widthVariable.replaceCalculation(uiNumberCalculation(value, true));
        replaceHeight = value => this.heightVariable.replaceCalculation(uiNumberCalculation(value, true));
        set = (left, top, width, height) => {
            const calculations = [uiNumberCalculation(left), uiNumberCalculation(top), uiNumberCalculation(width, true), uiNumberCalculation(height, true)];
            batch(() => {
                this.leftVariable.replaceCalculation(calculations[0]);
                this.topVariable.replaceCalculation(calculations[1]);
                this.widthVariable.replaceCalculation(calculations[2]);
                this.heightVariable.replaceCalculation(calculations[3]);
            });
            return this;
        }
        read = () => {
            const readers = [];
            try {
                const values = [this.leftVariable, this.topVariable, this.widthVariable, this.heightVariable].map(variable => {
                    const reader = new ManualVariable(variable);
                    readers.push(reader);
                    return reader.value;
                });
                const [left, top, width, height] = values;
                return Object.freeze({ left, top, width, height, right: left + width, bottom: top + height });
            }
            finally {
                for (const reader of readers) {
                    reader.dispose();
                }
            }
        }
    }

    let UIBinding = class UIBinding {
        constructor(owner, name, getValue, applyValue, { type = getValue instanceof VariableBase ? getValue.valueType : undefined, equals = Object.is, snapshot = value => value, phase = `write` } = {}) {
            if (typeof applyValue !== `function` || typeof equals !== `function` || typeof snapshot !== `function`)
                throw new Error(`Binding apply, equality and snapshot callbacks must be functions.`);

            if (phase !== `write` && phase !== `visibility`)
                throw new Error(`Binding phase must be write or visibility.`);

            this.owner = owner;
            this.name = name;
            this.variable = new DependentVariable(`${owner.safeName}_${name.replace(/\W/g, `_`)}`, uiCalculation(getValue), { type });
            this._applyValue = applyValue;
            this._equals = equals;
            this._snapshot = snapshot;
            this._phase = phase;
            this._reader = null;
            this._scheduler = null;
            this._lastValue = undefined;
            this._hasValue = false;
            this._disposed = false;
        }

        activate = (scheduler) => {
            assertUIMutationAllowed();
            if (this._disposed)
                throw new Error(`Cannot activate a disposed binding.`);

            if (this._reader !== null)
                return;

            this._scheduler = scheduler;
            this._reader = new ManualVariable(this.variable);
            this.variable.subscribe(this.refresh);
            this.refresh();
        }
        refresh = () => {
            assertUIMutationAllowed();
            if (this._reader === null || this._disposed)
                return;

            this._scheduler[this._phase](this.flush);
        }
        flush = () => {
            assertUIMutationAllowed();
            if (this._reader === null || this._disposed)
                return;

            this._scheduler.cancel(this.flush);
            const value = this._reader.value;
            if (this._hasValue && this._equals(value, this._lastValue))
                return;

            //Commit the display snapshot only after application succeeds. An explicit
            //refresh can retry a failed renderer without pretending it already drew.
            this._applyValue(value, this.owner);
            this._lastValue = this._snapshot(value);
            this._hasValue = true;
        }
        deactivate = () => {
            assertUIMutationAllowed();
            if (this._reader === null)
                return;

            this._scheduler.cancel(this.flush);
            this.variable.unsubscribe(this.refresh);
            this._reader.dispose();
            this._reader = null;
            this._scheduler = null;
            this._hasValue = false;
            this._lastValue = undefined;
        }
        dispose = () => {
            assertUIMutationAllowed();
            if (this._disposed)
                return;

            this.deactivate();
            this._disposed = true;
            if (this.owner._bindings.get(this.name) === this)
                this.owner._bindings.delete(this.name);
        }
    }

    // Reconcile trusted application markup without replacing retained controls or
    // text nodes. This is a presentation primitive, not an HTML sanitizer.
    let patchMarkup = (element, markup, { key = node => node.nodeType === 1 ? node.getAttribute("data-key") || node.id || null : null } = {}) => {
        if (!element?.ownerDocument || typeof markup !== "string" || typeof key !== "function")
            throw new TypeError("Markup reconciliation requires an element, text and a key function.");
        assertUIMutationAllowed();
        const document = element.ownerDocument, template = document.createElement("template");
        template.innerHTML = markup;
        const validate = parent => {
            const keys = new Set();
            for (const child of parent.childNodes) {
                const identity = key(child);
                if (identity != null) {
                    if (keys.has(identity)) throw new Error("Duplicate markup key: " + identity);
                    keys.add(identity);
                }
                if (child.nodeType === 1) validate(child);
            }
        };
        validate(template.content);
        const focused = document.activeElement;
        const controlSelection = element.contains(focused) && typeof focused.selectionStart === "number"
            ? [focused.selectionStart, focused.selectionEnd, focused.selectionDirection] : null;
        const selection = document.defaultView?.getSelection?.();
        const textSelection = selection?.rangeCount && element.contains(selection.anchorNode) && element.contains(selection.focusNode)
            ? {anchor:selection.anchorNode,anchorOffset:selection.anchorOffset,focus:selection.focusNode,focusOffset:selection.focusOffset} : null;
        let changes = 0;
        const compatible = (before, after) => before.nodeType === after.nodeType &&
            (before.nodeType !== 1 || before.tagName === after.tagName && before.namespaceURI === after.namespaceURI);
        const reconcile = (parent, desired) => {
            const previous = [...parent.childNodes], indexed = new Map();
            for (const child of previous) {
                const identity = key(child);
                if (identity !== null && identity !== undefined) {
                    if (indexed.has(identity)) throw new Error("Duplicate retained markup key: " + identity);
                    indexed.set(identity, child);
                }
            }
            const retained = new Set();
            let before = parent.firstChild;
            for (const candidate of [...desired.childNodes]) {
                const identity = key(candidate);
                let child = identity !== null && identity !== undefined ? indexed.get(identity) : before;
                if (child && (retained.has(child) || !compatible(child,candidate) ||
                    (identity == null && key(child) != null))) child = null;
                if (!child) {
                    child = candidate.cloneNode(true);
                    parent.insertBefore(child,before);
                    changes++;
                } else {
                    if (child !== before) {
                        if (typeof parent.moveBefore === "function" && child.parentNode === parent) parent.moveBefore(child,before);
                        else parent.insertBefore(child,before);
                        changes++;
                    }
                    if (child.nodeType === 3 || child.nodeType === 8) {
                        if (child.data !== candidate.data) {
                            let prefix = 0, suffix = 0;
                            while (prefix < child.data.length && prefix < candidate.data.length && child.data[prefix] === candidate.data[prefix]) prefix++;
                            while (suffix < child.data.length-prefix && suffix < candidate.data.length-prefix &&
                                child.data[child.data.length-1-suffix] === candidate.data[candidate.data.length-1-suffix]) suffix++;
                            child.replaceData(prefix,child.data.length-prefix-suffix,candidate.data.slice(prefix,candidate.data.length-suffix));
                            changes++;
                        }
                    } else if (child.nodeType === 1) {
                        for (const attribute of [...child.attributes]) {
                            if (!candidate.hasAttribute(attribute.name) && !(child.tagName === "DETAILS" && attribute.name === "open")) {
                                child.removeAttribute(attribute.name);changes++;
                            }
                        }
                        for (const attribute of [...candidate.attributes]) {
                            if (child.getAttribute(attribute.name) !== attribute.value) {
                                child.setAttribute(attribute.name,attribute.value);changes++;
                            }
                        }
                        reconcile(child,candidate);
                    }
                }
                retained.add(child);
                before = child.nextSibling;
            }
            for (const child of previous) if (!retained.has(child)) {child.remove();changes++;}
        };
        reconcile(element,template.content);
        if (focused?.isConnected && element.contains(focused) && document.activeElement !== focused) focused.focus({preventScroll:true});
        if (controlSelection && focused?.isConnected) focused.setSelectionRange(...controlSelection);
        if (textSelection && textSelection.anchor.isConnected && textSelection.focus.isConnected) {
            const limit = node => node.nodeType === 3 ? node.length : node.childNodes.length;
            selection.setBaseAndExtent(textSelection.anchor,Math.min(textSelection.anchorOffset,limit(textSelection.anchor)),
                textSelection.focus,Math.min(textSelection.focusOffset,limit(textSelection.focus)));
        }
        return changes;
    };


    const UIStyle = Object.freeze({
        px(value) {
            if (typeof value === `number` && Number.isFinite(value))
                return `${value}px`;

            if (typeof value === `string`)
                return value;

            throw new Error(`Expected a finite length or a browser length string.`);
        },
        color(value) {
            if (typeof value === `string`)
                return value;

            if (typeof value === `number` && Number.isInteger(value) && value >= 0 && value <= 0xFFFFFFFF)
                return `#${value.toString(16).padStart(8, `0`)}`;

            if (value && typeof value.cssString === `string`)
                return value.cssString;

            throw new Error(`Expected a color string, RGBA uint or Color.`);
        }
    });

    let UIElement = class UIElement {
        constructor(name, { document: documentObject = globalThis.document, element = null, tag = `div`, shown = true, scheduler = null, ownsElement = true } = {}) {
            if (currentCalculation !== null)
                throw new Error(`Cannot construct UI during a calculation.`);

            assertOutsideStateTransaction(`UI construction`);

            if (typeof name !== `string` || name.trim() === ``)
                throw new Error(`UI name must be a non-empty string.`);

            documentObject = element?.ownerDocument ?? documentObject;
            if (!documentObject || typeof documentObject.createElement !== `function`)
                throw new Error(`Constructing UI requires a document.`);

            if (element !== null && (element.nodeType !== 1 || typeof element.appendChild !== `function`))
                throw new Error(`element must be a DOM element.`);

            if (scheduler !== null && !(scheduler instanceof RenderScheduler))
                throw new Error(`scheduler must be a RenderScheduler.`);

            this.document = documentObject;
            this.element = element ?? documentObject.createElement(tag);
            if (typeof ownsElement !== `boolean`) throw new TypeError(`Element ownership must be boolean.`);
            this._ownsElement = ownsElement;
            this._preservedElementState = { hidden:this.element.hidden, display:this.element.style.display };
            this.name = name;
            this.safeName = `UI${UIElement._nextId++}_${name.replace(/\W/g, `_`)}`;
            this.element.id ||= name;
            this.parent = null;
            this._children = [];
            this._bindings = new Map();
            this._cleanups = new Set();
            this._activeResources = new Set();
            this._visibilityCallbacks = new Set();
            this._scheduler = scheduler;
            this._ownsScheduler = false;
            this._mounted = false;
            this._available = false;
            this._active = false;
            this._disposed = false;
            this._display = this.element.style.display === `none` ? `` : this.element.style.display;
            this._listController = null;
            this._virtualController = null;
            this._asyncController = null;
            this._fitter = null;
            this.shown = new BooleanVariable(`${this.safeName}Shown`, Boolean(shown));
            this.rect = new DynamicRectangle(this.safeName);
            this._shownCalculation = () => true;
            this._visibilityBinding = new UIBinding(this, `Visibility`, () => Boolean(this.shown.value && this._shownCalculation()), this._setActive, { type: VariableType.BOOLEAN, phase: `visibility` });
            this.element.hidden = true;
            this.element.style.display = `none`;
        }
        static _nextId = 1;

        //#region Composition and mounting

        get children() {
            return Object.freeze(this._children.slice());
        }
        get scheduler() {
            return this.parent?.scheduler ?? this._scheduler;
        }
        get isMounted() {
            return this.parent ? this.parent.isMounted : this._mounted;
        }
        get isActive() {
            return this._active;
        }
        get isDisposed() {
            return this._disposed;
        }
        _assertAlive() {
            assertUIMutationAllowed();

            if (this._disposed)
                throw new Error(`UI element ${this.name} is disposed.`);
        }
        add = (child) => {
            this._assertAlive();
            if (!(child instanceof UIElement) || child._disposed)
                throw new Error(`Child must be a live UIElement.`);

            if (this._bindings.has(`Text`))
                throw new Error(`Use a named text child before adding other children.`);

            if (this._listController !== null && !this._listController.updating)
                throw new Error(`This element's children are owned by bindChildren.`);

            if (child.document !== this.document)
                throw new Error(`Reparenting across documents is not supported.`);

            for (let ancestor = this; ancestor !== null; ancestor = ancestor.parent) {
                if (ancestor === child)
                    throw new Error(`UI ownership cannot contain a cycle.`);
            }

            if (child._scheduler !== null && !child._ownsScheduler && child._scheduler !== this.scheduler)
                throw new Error(`Only a root chooses its render scheduler.`);

            if (child.parent === this)
                return child;

            if (child.parent?._listController !== null && child.parent?._listController !== undefined)
                throw new Error(`Remove a keyed child through its source collection.`);

            child.unmount();
            if (child._ownsScheduler) {
                child._scheduler.dispose();
                child._scheduler = null;
                child._ownsScheduler = false;
            }

            child.parent = this;
            this._children.push(child);
            this.element.appendChild(child.element);
            if (child._bindings.has(`Rectangle`) && (!this.element.style.position || this.element.style.position === `static`))
                this.element.style.position = `relative`;

            if (this._active)
                child._connect(true);

            return child;
        }
        addPanel = (name, options = {}) => this.add(new UIElementDiv(name, { ...options, document: this.document }));
        addText = (name, text = ``, options = {}) => {
            const child = this.add(new UIElement(name, { ...options, tag: options.tag ?? `span`, document: this.document }));
            if (typeof text === `function` || text instanceof VariableBase) {
                child.bindText(text);
            }
            else {
                child.setText(text);
            }

            return child;
        }
        addButton = (name, text, onClick, options = {}) => this.add(new UIButton(name, text, onClick, { ...options, document: this.document }));
        addInput = (name, options = {}) => this.add(new UIInputElement(name, { ...options, document: this.document }));
        mount = (target) => {
            this._assertAlive();
            if (this.parent !== null)
                throw new Error(`Mount the root; a child is mounted through its parent.`);

            if (!target || typeof target.appendChild !== `function` || (target.ownerDocument ?? target) !== this.document)
                throw new Error(`Mount target must belong to this document.`);

            if (target === this.element || this.element.contains(target))
                throw new Error(`Cannot mount an element into its descendant.`);

            if (this._scheduler === null) {
                const view = this.document.defaultView;
                this._scheduler = new RenderScheduler({ requestFrame: view?.requestAnimationFrame?.bind(view), cancelFrame: view?.cancelAnimationFrame?.bind(view) });
                this._ownsScheduler = true;
            }

            target.appendChild(this.element);
            this._mounted = true;
            this._connect(true);
            return this;
        }
        unmount = () => {
            this._assertAlive();
            this._assertCanLeaveParent();
            this._connect(false);
            if (this.parent !== null) {
                const siblings = this.parent._children;
                siblings.splice(siblings.indexOf(this), 1);
                this.parent = null;
            }

            this._mounted = false;
            if (this._ownsElement) this.element.remove();
            else {
                this.element.hidden = this._preservedElementState.hidden;
                this.element.style.display = this._preservedElementState.display;
            }
            return this;
        }
        _assertCanLeaveParent() {
            const list = this.parent?._listController;
            if (list && !list.updating && !list._disposed && !this.parent._disposed)
                throw new Error(`Remove a keyed child through its source collection.`);
        }
        remove = (child, { dispose = false } = {}) => {
            this._assertAlive();
            if (child.parent !== this)
                throw new Error(`Element is not this parent's child.`);

            if (this._listController !== null)
                throw new Error(`Remove a keyed child through its source collection.`);

            if (dispose) {
                child.dispose();
            }
            else {
                child.unmount();
            }

            return child;
        }

        //#endregion Composition and mounting

        //#region Visibility and demand

        _connect(available, immediate = false) {
            if (this._available === available)
                return;

            this._available = available;
            if (available) {
                this._visibilityBinding.activate(this.scheduler);
                if (immediate)
                    this._visibilityBinding.flush();
            }
            else {
                this._visibilityBinding.deactivate();
                this._setActive(false);
            }
        }
        _setActive = (active) => {
            if (this._active === active)
                return;

            this._active = active;
            this.element.hidden = !active;
            this.element.style.display = active ? this._display : `none`;
            const errors = [];
            const apply = callback => {
                try {
                    callback();
                }
                catch (error) {
                    errors.push(error);
                }
            };
            for (const binding of this._bindings.values()) {
                apply(() => active ? binding.activate(this.scheduler) : binding.deactivate());
            }

            for (const resource of this._activeResources) {
                apply(() => active ? resource.activate() : resource.deactivate());
            }

            for (const child of this._children) {
                apply(() => child._connect(active, true));
            }

            apply(() => this._activeChanged(active));
            for (const callback of [...this._visibilityCallbacks]) {
                if (this._visibilityCallbacks.has(callback))
                    apply(() => callback(active));
            }

            if (errors.length === 1)
                throw errors[0];

            if (errors.length > 1)
                throw new AggregateError(errors, `UI activation failed.`);
        }
        _activeChanged(active) {
        }
        show = () => {
            this._assertAlive();
            this.shown.value = true;
            return this;
        }
        hide = () => {
            this._assertAlive();
            this.shown.value = false;
            return this;
        }
        toggle = () => {
            this._assertAlive();
            this.shown.value = !this.shown.value;
            return this;
        }
        bindShown = (source) => {
            this._assertAlive();
            this._shownCalculation = uiCalculation(source);
            this._visibilityBinding.variable.replaceCalculation(() => Boolean(this.shown.value && this._shownCalculation()));
            this._visibilityBinding.refresh();
            return this;
        }
        onVisibility = (callback) => {
            this._assertAlive();
            if (typeof callback !== `function`)
                throw new Error(`Visibility callback must be a function.`);

            this._visibilityCallbacks.add(callback);
            return () => {
                assertUIMutationAllowed();
                return this._visibilityCallbacks.delete(callback);
            };
        }
        _ownActive(resource) {
            this._assertAlive();
            this._activeResources.add(resource);
            if (this._active)
                resource.activate();

            return resource;
        }
        refresh = () => {
            this._assertAlive();
            this._visibilityBinding.refresh();
            for (const binding of this._bindings.values()) {
                binding.refresh();
            }
        }

        //#endregion Visibility and demand

        //#region Binding and DOM operations

        bind = (name, source, applyValue, options = {}) => {
            this._assertAlive();
            if (typeof name !== `string` || name === ``)
                throw new Error(`Binding name must be a non-empty string.`);

            const binding = new UIBinding(this, name, source, applyValue, options);
            this._bindings.get(name)?.dispose();
            this._bindings.set(name, binding);
            if (this._active)
                binding.activate(this.scheduler);

            return binding;
        }
        bindText = (source) => {
            if (this._children.length !== 0)
                throw new Error(`Text bindings require a leaf element.`);

            const calculate = uiCalculation(source);
            return this.bind(`Text`, () => `${calculate() ?? ``}`, value => this.setText(value), { type: VariableType.STRING });
        }
        setText = (value) => {
            this._assertAlive();
            if (this._children.length !== 0)
                throw new Error(`Use a named text child inside a panel.`);

            const text = `${value ?? ``}`;
            if (this.element.textContent !== text) {
                this.element.textContent = text;
                this._fitter?.refresh();
            }

            return this;
        }
        setStyle = (styles) => {
            this._assertAlive();
            if (!styles || typeof styles !== `object` || `cssText` in styles)
                throw new Error(`Styles must be individual JavaScript style properties.`);

            for (const [property, value] of Object.entries(styles)) {
                if (property === `display`) {
                    this._display = `${value ?? ``}`;
                    if (this._active)
                        this.element.style.display = this._display;
                }
                else {
                    this.element.style[property] = value ?? ``;
                }
            }

            return this;
        }
        bindStyle = (property, source, format = value => value ?? ``) => {
            if (typeof property !== `string` || property === `cssText` || property === `` || typeof format !== `function`)
                throw new Error(`Expected a style property and formatter.`);

            const calculate = uiCalculation(source);
            return this.bind(`Style_${property}`, () => `${format(calculate())}`, value => this.setStyle({ [property]: value }), { type: VariableType.STRING });
        }
        bindProperty = (property, source, type) => {
            if (typeof property !== `string` || property === `` || [`innerHTML`, `outerHTML`, `srcdoc`, `textContent`, `hidden`].includes(property))
                throw new Error(`Use a dedicated safe binding for this property.`);

            //Common native properties have an explicit DOM type. Other properties
            //use the source variable's declared contract or the caller's type.
            const propertyTypes = { value: VariableType.STRING, src: VariableType.STRING, checked: VariableType.BOOLEAN, disabled: VariableType.BOOLEAN };
            const valueType = type ?? (Object.hasOwn(propertyTypes, property) ? propertyTypes[property] : source instanceof VariableBase ? source.valueType : undefined);
            return this.bind(`Property_${property}`, source, value => {
                if (!Object.is(this.element[property], value))
                    this.element[property] = value;
            }, { type: valueType });
        }
        bindAttribute = (name, source) => {
            const calculate = uiCalculation(source);
            return this.bind(`Attribute_${name}`, () => {
                const value = calculate();
                return value === false || value === null || value === undefined ? null : value === true ? `` : `${value}`;
            }, value => {
                if (value === null) {
                    this.element.removeAttribute(name);
                }
                else {
                    this.element.setAttribute(name, value);
                }
            }, { type: VariableType.nullable(VariableType.STRING) });
        }
        bindClass = (name, source) => {
            const calculate = uiCalculation(source);
            return this.bind(`Class_${name}`, () => Boolean(calculate()), value => this.element.classList.toggle(name, value), { type: VariableType.BOOLEAN });
        }
        on = (type, callback, options) => {
            this._assertAlive();
            if (typeof type !== `string` || typeof callback !== `function`)
                throw new Error(`Expected an event name and callback.`);

            const listener = event => {
                if (this._active && !this._disposed)
                    callback(event, this);
            };
            const dispose = () => {
                assertUIMutationAllowed();
                this.element.removeEventListener(type, listener, options);
                this._cleanups.delete(dispose);
            };
            this.element.addEventListener(type, listener, options);
            this._cleanups.add(dispose);
            return dispose;
        }
        own = (item) => {
            this._assertAlive();
            const cleanup = typeof item === `function` ? item : item?.dispose;
            if (typeof cleanup !== `function`)
                throw new Error(`Owned resources require a dispose function.`);

            this._cleanups.add(typeof item === `function` ? item : () => item.dispose());
            return item;
        }

        //#endregion Binding and DOM operations

        //#region Layout

        makeRow = ({ gap = 0, padding = 0, scroll = false, wrap = false } = {}) => {
            this.setStyle({ display: `flex`, flexDirection: `row`, gap: UIStyle.px(gap), padding: UIStyle.px(padding), flexWrap: wrap ? `wrap` : `nowrap`, overflowX: scroll ? `auto` : ``, minWidth: `0`, minHeight: `0` });
            return this;
        }
        makeColumn = ({ gap = 0, padding = 0, scroll = false } = {}) => {
            this.setStyle({ display: `flex`, flexDirection: `column`, gap: UIStyle.px(gap), padding: UIStyle.px(padding), overflowY: scroll ? `auto` : ``, minWidth: `0`, minHeight: `0` });
            return this;
        }
        makeScrollableRow = options => this.makeRow({ ...options, scroll: true });
        makeScrollableColumn = options => this.makeColumn({ ...options, scroll: true });
        useExplicitLayout = () => {
            this._assertAlive();
            if (this.parent && (!this.parent.element.style.position || this.parent.element.style.position === `static`))
                this.parent.element.style.position = `relative`;

            if (!this._bindings.has(`Rectangle`)) {
                this.setStyle({ position: `absolute`, boxSizing: `border-box` });
                this.bind(`Rectangle`, () => ({ left: this.rect.left, top: this.rect.top, width: this.rect.width, height: this.rect.height }), rect => {
                    this.setStyle({ left: UIStyle.px(rect.left), top: UIStyle.px(rect.top), width: UIStyle.px(rect.width), height: UIStyle.px(rect.height) });
                    this._fitter?.refresh();
                }, { type: VariableType.RECORD, equals: (a, b) => a.left === b.left && a.top === b.top && a.width === b.width && a.height === b.height });
            }

            return this;
        }
        setRect = (left, top, width, height) => {
            this._assertAlive();
            this.rect.set(left, top, width, height);
            this.useExplicitLayout();
            return this;
        }
        replaceLeft = value => {
            this._assertAlive();
            this.rect.replaceLeft(value);
            this.useExplicitLayout();
            return this;
        }
        replaceTop = value => {
            this._assertAlive();
            this.rect.replaceTop(value);
            this.useExplicitLayout();
            return this;
        }
        replaceWidth = value => {
            this._assertAlive();
            this.rect.replaceWidth(value);
            this.useExplicitLayout();
            return this;
        }
        replaceHeight = value => {
            this._assertAlive();
            this.rect.replaceHeight(value);
            this.useExplicitLayout();
            return this;
        }
        get left() {
            return this.rect.left;
        }
        get top() {
            return this.rect.top;
        }
        get width() {
            return this.rect.width;
        }
        get height() {
            return this.rect.height;
        }
        get right() {
            return this.rect.right;
        }
        get bottom() {
            return this.rect.bottom;
        }
        observeSize = options => this._ownActive(new UIElementSize(this, options));
        fitText = options => {
            this._assertAlive();
            const fitter = new UITextFitter(this, options);
            this._fitter?.dispose();
            this._fitter = this._ownActive(fitter);
            return this._fitter;
        }
        bindChildren = (source, create, options = {}) => {
            this._assertAlive();
            if (typeof create !== `function` || (options.key !== undefined && typeof options.key !== `function`) || (options.update != null && typeof options.update !== `function`))
                throw new Error(`List creation, key and update callbacks must be functions.`);

            this._listController?.dispose();
            const controller = new UIChildList(this, source, create, options);
            this._listController = controller;
            return controller;
        }

        bindVirtualChildren = (source, create, options = {}) => {
            this._assertAlive();
            this._virtualController?.dispose();
            this._listController?.dispose();
            const controller = new UIVirtualList(this, source, create, options);
            this._virtualController = this._ownActive(controller);
            return controller;
        }
        bindMarkup = (source, options = {}) => {
            this._assertAlive();
            if (this._children.length) throw new Error(`Markup bindings require an unmanaged child tree.`);
            return this.bind(`Markup`, source, value => patchMarkup(this.element, value, options), {type:VariableType.STRING});
        }
        bindAsyncContent = (source, load, options = {}) => {
            this._assertAlive();
            this._asyncController?.dispose();
            const controller = new UIAsyncContent(this, source, load, options);
            this._asyncController = this._ownActive(controller);
            return controller;
        }
        bindAsyncText = (source, load, { type, onLoading = null, onError = null, placeholder = `` } = {}) => {
            if (this._children.length !== 0)
                throw new Error(`Asynchronous text requires a leaf element.`);

            let text = ``;
            return this.bindAsyncContent(source, load, {
                type,
                onLoading: key => {
                    text = ``;
                    this.setText(placeholder);
                    onLoading?.(key);
                },
                apply: value => {
                    text = String(value ?? ``);
                    this.setText(text);
                },
                appendBatch: values => {
                    text += values.map(value => String(value ?? ``)).join(``);
                    this.setText(text);
                },
                onError
            });
        }
        bindAsyncImage = (source, load, { type, onLoading = null, onError = null, placeholder = null } = {}) => {
            if (this.element.tagName?.toLowerCase() !== `img`)
                throw new Error(`Asynchronous image content requires an img element.`);

            let ownedUrl = null;
            const urls = this.document.defaultView?.URL ?? globalThis.URL;
            const clear = () => {
                if (ownedUrl !== null) {
                    urls.revokeObjectURL(ownedUrl);
                    ownedUrl = null;
                }

                this.element.removeAttribute(`src`);
            };
            return this.bindAsyncContent(source, load, {
                type,
                onLoading: key => {
                    clear();
                    if (placeholder !== null)
                        this.element.src = placeholder;

                    onLoading?.(key);
                },
                apply: value => {
                    clear();
                    if (typeof value === `string`) {
                        this.element.src = value;
                    }
                    else if (typeof Blob !== `undefined` && value instanceof Blob && typeof urls?.createObjectURL === `function`) {
                        ownedUrl = urls.createObjectURL(value);
                        this.element.src = ownedUrl;
                    }
                    else {
                        throw new TypeError(`Image loaders must return a URL string or Blob.`);
                    }
                },
                onDeactivate: clear,
                onError
            });
        }

        //#endregion Layout

        //#region Disposal

        dispose = () => {
            if (this._disposed)
                return;

            this._assertAlive();
            this._assertCanLeaveParent();
            const errors = [];
            const clean = callback => {
                try {
                    callback();
                }
                catch (error) {
                    errors.push(error);
                }
            };
            clean(() => this._connect(false));
            this._disposed = true;
            for (const child of this._children.slice()) {
                clean(child.dispose);
            }

            for (const binding of [...this._bindings.values()]) {
                clean(binding.dispose);
            }

            clean(this._visibilityBinding.dispose);
            for (const resource of [...this._activeResources]) {
                clean(resource.dispose);
            }

            for (const cleanup of this._cleanups) {
                clean(cleanup);
            }

            this._cleanups.clear();
            this._activeResources.clear();
            this._visibilityCallbacks.clear();
            if (this.parent !== null) {
                const siblings = this.parent._children;
                siblings.splice(siblings.indexOf(this), 1);
                this.parent = null;
            }

            this._children.length = 0;
            this._mounted = false;
            if (this._ownsElement) this.element.remove();
            else {
                this.element.hidden = this._preservedElementState.hidden;
                this.element.style.display = this._preservedElementState.display;
            }
            if (this._ownsScheduler)
                clean(this._scheduler.dispose);

            if (errors.length === 1)
                throw errors[0];

            if (errors.length > 1)
                throw new AggregateError(errors, `Multiple UI resources failed to dispose.`);
        }

        //#endregion Disposal
    }

    let UIElementDiv = class UIElementDiv extends UIElement {
        constructor(name, options = {}) {
            super(name, { ...options, tag: `div` });
        }
    }


    let UIChildList = class UIChildList {
        constructor(owner, source, create, options = {}) {
            const view = source instanceof ReactiveCollectionView ? source : null;
            const { key = view === null ? item => item : (_item, index) => view.idAt(index), update = null, equals = Object.is } = options;
            if (typeof create !== `function` || typeof key !== `function` || typeof equals !== `function` || (update !== null && typeof update !== `function`))
                throw new Error(`List creation, key and update callbacks must be functions.`);

            if (owner._children.length !== 0)
                throw new Error(`bindChildren requires an empty host.`);

            this.owner = owner;
            this._create = create;
            this._key = key;
            this._update = update;
            this._entries = new Map();
            this.updating = false;
            this._disposed = false;
            if (view === null) {
                const calculate = uiCalculation(source);
                this._binding = owner.bind(`Children`, () => Array.from(calculate()), this._apply, { type: VariableType.ARRAY, equals });
            }
            else {
                //A dirty sort key may leave the actual row order unchanged.
                //Read the layout revision first; only materialize on a real change.
                this._binding = owner.bind(`Children`, () => view.revision, () => this._apply(view.toArray()), { type: VariableType.INTEGER });
            }

            owner._cleanups.add(this.dispose);
        }

        _apply = items => {
            const entries = new Map();
            const created = [];
            //Validate the complete key set before changing the owned tree.
            for (let index = 0; index < items.length; index++) {
                const item = items[index];
                const key = this._key(item, index);
                if (entries.has(key))
                    throw new Error(`Duplicate UI list key: ${String(key)}.`);

                entries.set(key, { item, index, child: this._entries.get(key)?.child ?? null });
            }

            try {
                for (const entry of entries.values()) {
                    if (entry.child !== null) {
                        if (entry.child.isDisposed)
                            throw new Error(`A keyed child was disposed outside its collection.`);

                        continue;
                    }

                    const child = this._create(entry.item, entry.index);
                    if (!(child instanceof UIElement) || child.isDisposed || child.parent !== null || child.isMounted || child.document !== this.owner.document)
                        throw new Error(`List factories must return a detached UIElement from the same document.`);

                    if (created.includes(child))
                        throw new Error(`List factories must create a separate element for each key.`);

                    entry.child = child;
                    created.push(child);
                }
            }
            catch (error) {
                const errors = [error];
                for (const child of created) {
                    try {
                        child.dispose();
                    }
                    catch (cleanupError) {
                        errors.push(cleanupError);
                    }
                }

                if (errors.length > 1)
                    throw new AggregateError(errors, `List creation and cleanup failed.`);

                throw error;
            }

            const errors = [];
            const attempt = callback => {
                try {
                    callback();
                    return true;
                }
                catch (error) {
                    errors.push(error);
                    return false;
                }
            };
            const focused = this.owner.document.activeElement;
            const selection = focused && typeof focused.selectionStart === `number` ? { start: focused.selectionStart, end: focused.selectionEnd, direction: focused.selectionDirection } : null;
            this.updating = true;
            try {
                //Disposal is irreversible. Finish reconciling the desired membership even
                //if a removed child's user cleanup fails, then report every failure.
                for (const [key, entry] of this._entries) {
                    if (!entries.has(key))
                        attempt(entry.child.dispose);
                }

                for (const [key, entry] of entries) {
                    const attached = attempt(() => this.owner.add(entry.child));
                    if (!attached) {
                        entries.delete(key);
                        attempt(entry.child.dispose);
                    }
                }

                let before = this.owner.element.firstChild;
                for (const entry of entries.values()) {
                    attempt(() => {
                        const node = entry.child.element;
                        if (node !== before && !(before === null && node === this.owner.element.lastChild)) {
                            if (typeof this.owner.element.moveBefore === `function`) {
                                this.owner.element.moveBefore(node, before);
                            }
                            else {
                                this.owner.element.insertBefore(node, before);
                            }
                        }

                        before = node.nextSibling;
                    });
                }

                //Older browsers blur a focused descendant during insertBefore. Restore
                //the retained control before running application update callbacks.
                if (focused?.isConnected && this.owner.element.contains(focused) && this.owner.document.activeElement !== focused) {
                    attempt(() => {
                        focused.focus({ preventScroll: true });
                        if (selection !== null)
                            focused.setSelectionRange(selection.start, selection.end, selection.direction);
                    });
                }

                this.owner._children = [...entries.values()].map(entry => entry.child);
                this._entries = entries;
                for (const entry of entries.values()) {
                    if (this._update !== null)
                        attempt(() => this._update(entry.child, entry.item, entry.index));
                }
            }
            finally {
                this.updating = false;
            }

            if (errors.length === 1)
                throw errors[0];

            if (errors.length > 1)
                throw new AggregateError(errors, `UI list reconciliation failed.`);
        }

        refresh = () => this._binding.refresh();
        dispose = () => {
            assertUIMutationAllowed();
            if (this._disposed)
                return;

            this._disposed = true;
            this.owner._cleanups.delete(this.dispose);
            this._binding.dispose();
            const errors = [];
            for (const entry of this._entries.values()) {
                try {
                    entry.child.dispose();
                }
                catch (error) {
                    errors.push(error);
                }
            }

            this._entries.clear();
            if (this.owner._listController === this)
                this.owner._listController = null;

            if (errors.length === 1)
                throw errors[0];

            if (errors.length > 1)
                throw new AggregateError(errors, `UI list cleanup failed.`);
        }
    }

    //#region Indexed layout

    //Fixed-height lists need no per-item allocation. Variable-height lists
    //maintain sparse measured deltas in a Fenwick tree, with amortized growth.
    let VirtualListLayout = class VirtualListLayout {
        constructor(count = 0, { estimatedHeight = 32, variableHeight = false } = {}) {
            if (!Number.isFinite(estimatedHeight) || estimatedHeight <= 0 || typeof variableHeight !== `boolean`)
                throw new RangeError(`Virtual rows need a positive estimated height.`);

            this.estimatedHeight = estimatedHeight;
            this.variableHeight = variableHeight;
            this._count = 0;
            this._capacity = 0;
            this._tree = new Map();
            this._measured = new Map();
            this.setCount(count);
        }
        get count() { return this._count; }
        get totalHeight() { return this.offsetAt(this._count); }
        get measuredCount() { return this._measured.size; }
        _validateIndex(index, end = false) {
            if (!Number.isSafeInteger(index) || index < 0 || index > this.count - (end ? 0 : 1))
                throw new RangeError(`Virtual row index is out of range.`);
        }
        _add(index, delta) {
            //Use arithmetic, rather than signed 32-bit bitwise indexing, above
            //the signed range. The sparse tree needs no full-length array.
            for (let next = index + 1; next <= this._capacity;) {
                const value = (this._tree.get(next) ?? 0) + delta;
                if (Math.abs(value) < 1e-10) {
                    this._tree.delete(next);
                }
                else {
                    this._tree.set(next, value);
                }

                next += next <= 0x7fffffff ? next & -next : Number(BigInt(next) & -BigInt(next));
            }
        }
        _prefix(index) {
            let result = 0;
            for (let next = index; next > 0;) {
                result += this._tree.get(next) ?? 0;
                next -= next <= 0x7fffffff ? next & -next : Number(BigInt(next) & -BigInt(next));
            }

            return result;
        }
        setCount(count) {
            if (!Number.isSafeInteger(count) || count < 0 || count > 0xffffffff || !Number.isFinite(count * this.estimatedHeight))
                throw new RangeError(`Invalid virtual row count.`);

            if (count === this._count)
                return false;

            if (this.variableHeight) {
                if (count > this._capacity) {
                    this._capacity = 2 ** Math.ceil(Math.log2(Math.max(1, count)));
                    this._tree.clear();
                    for (const [index, height] of this._measured) {
                        this._add(index, height - this.estimatedHeight);
                    }
                }

                if (count < this._count) {
                    for (const [index, height] of this._measured) {
                        if (index >= count) {
                            this._add(index, this.estimatedHeight - height);
                            this._measured.delete(index);
                        }
                    }
                }
            }

            this._count = count;
            return true;
        }
        resetMeasurements() {
            if (!this._measured.size)
                return false;

            this._measured.clear();
            this._tree.clear();
            return true;
        }
        offsetAt(index) {
            this._validateIndex(index, true);
            return index * this.estimatedHeight + (this.variableHeight ? this._prefix(index) : 0);
        }
        heightAt(index) {
            this._validateIndex(index);
            return this._measured.get(index) ?? this.estimatedHeight;
        }
        setHeight(index, height) {
            this._validateIndex(index);
            if (!this.variableHeight)
                throw new Error(`Cannot measure a fixed-height list.`);

            if (!Number.isFinite(height) || height <= 0)
                throw new RangeError(`Measured row height must be positive.`);

            const before = this.heightAt(index);
            if (Math.abs(height - before) < 0.01)
                return false;

            if (height === this.estimatedHeight) {
                this._measured.delete(index);
            }
            else {
                this._measured.set(index, height);
            }

            this._add(index, height - before);
            return true;
        }
        indexAt(offset) {
            if (!Number.isFinite(offset))
                throw new TypeError(`Virtual offset must be finite.`);

            if (offset <= 0 || this.count === 0)
                return 0;

            if (offset >= this.totalHeight)
                return this.count;

            if (!this.variableHeight)
                return Math.min(this.count, Math.floor(offset / this.estimatedHeight));

            //Fenwick binary lifting finds the largest prefix not exceeding the
            //offset in logarithmic work, regardless of the number of rows.
            let index = 0;
            let sum = 0;
            for (let bit = this._capacity; bit >= 1; bit /= 2) {
                const next = index + bit;
                if (next <= this.count) {
                    const height = bit * this.estimatedHeight + (this._tree.get(next) ?? 0);
                    if (sum + height <= offset) {
                        sum += height;
                        index = next;
                    }
                }
            }

            return index;
        }
        range(scrollTop, viewportHeight, overscan = 0) {
            if (![scrollTop, viewportHeight, overscan].every(Number.isFinite) || viewportHeight < 0 || overscan < 0)
                throw new RangeError(`Invalid virtual viewport.`);

            const total = this.totalHeight;
            const top = Math.max(0, Math.min(scrollTop, Math.max(0, total - viewportHeight)));
            const start = this.indexAt(Math.max(0, top - overscan));
            const limit = Math.min(total, top + viewportHeight + overscan);
            let end = this.indexAt(limit);
            if (end < this.count && this.offsetAt(end) < limit)
                end++;

            return Object.freeze({ start, end: Math.max(start, end), top: this.offsetAt(start), total });
        }
    };

    //#endregion Indexed layout

    let UIVirtualList = class UIVirtualList {
        constructor(owner, source, create, options = {}) {
            const view = source instanceof ReactiveCollectionView ? source : null;
            const { key = view === null ? (_item, index) => index : (_item, index) => view.idAt(index),
                update = null, estimatedHeight = 32, variableHeight = false, overscan = estimatedHeight * 3,
                resetKey = view === null ? () => 0 : () => view.revision,
                indexOfKey = view !== null && options.key === undefined ? view.indexOfKey : null,
                followBottom = false, followOnReachBottom = followBottom } = options;
            if (!(owner instanceof UIElement) || owner.children.length !== 0)
                throw new Error(`Virtual lists require an empty UIElement host.`);

            if (typeof create !== `function` || typeof key !== `function` || update !== null && typeof update !== `function` ||
                typeof resetKey !== `function` || indexOfKey !== null && typeof indexOfKey !== `function` || typeof followBottom !== `boolean` || typeof followOnReachBottom !== `boolean` || !Number.isFinite(overscan) || overscan < 0)
                throw new TypeError(`Invalid virtual list options.`);

            //Indexed sources avoid materializing an iterator or copying a huge list.
            const count = typeof source?.count === `function` ? source.count.bind(source) : () => source.length;
            const itemAt = typeof source?.itemAt === `function` ? source.itemAt.bind(source) : index => source.at(index);
            if (source === null || source === undefined || typeof source.at !== `function` && typeof source.itemAt !== `function`)
                throw new TypeError(`Virtual lists require an indexed source.`);

            this.owner = owner;
            this.layout = new VirtualListLayout(0, { estimatedHeight, variableHeight });
            this._count = count;
            this._itemAt = itemAt;
            this._overscan = overscan;
            this._indexOfKey = indexOfKey;
            this._key = key;
            this._followingBottom = followBottom;
            this._followOnReachBottom = followOnReachBottom;
            this._expectedScrollTop = null;
            this._navigation = null;
            this._anchor = null;
            this._anchorScrollTop = null;
            this._resetKey = undefined;
            this._hasResetKey = false;
            this._active = false;
            this._disposed = false;
            this._rows = new Map();
            this._keyHeights = new Map();
            this._viewportWidth = 0;
            this._observer = null;
            this._measurement = null;
            this._window = new Variable(`${owner.safeName}VirtualWindow`, Object.freeze({ start: 0, end: 0, revision: 0 }), { type: VariableType.RECORD });
            this._revision = 0;
            this._countBinding = owner.bind(`VirtualCount`, () => ({ count: count(), reset: resetKey() }), value => {
                const currentTop = this.owner.element.scrollTop || 0;
                // A selection/focus reconciliation may run before this layout
                // binding and already hold the new item indices. Retain the
                // previously measured key while the reader has not scrolled.
                const anchor = this._anchor !== null && Math.abs(currentTop - this._anchorScrollTop) < 1
                    ? this._anchor : this._captureAnchor();
                const reset = this._hasResetKey && !Object.is(this._resetKey, value.reset);
                const changed = this.layout.setCount(value.count);
                let index = anchor?.index ?? 0;
                if (anchor !== null && this._indexOfKey !== null) {
                    const resolved = this._indexOfKey(anchor.key);
                    if (Number.isSafeInteger(resolved) && resolved >= 0 && resolved < value.count)
                        index = resolved;
                }

                if (reset || anchor !== null && index !== anchor.index) {
                    this.layout.resetMeasurements();
                    // Only visited rows have measurements. Preserve those by ID
                    // through insertions and sorting instead of estimating them
                    // again and jumping the reader to a different pixel offset.
                    if (this._indexOfKey !== null) {
                        for (const [key, height] of this._keyHeights) {
                            const current = this._indexOfKey(key);
                            if (Number.isSafeInteger(current) && current >= 0 && current < value.count)
                                this.layout.setHeight(current, height);
                            else this._keyHeights.delete(key);
                        }
                    }
                }

                if (changed || reset || anchor !== null && index !== anchor.index)
                    this._measurement = null;

                this._hasResetKey = true;
                this._resetKey = value.reset;
                if (changed || reset || anchor !== null && index !== anchor.index)
                    this._revision++;

                this.content.setStyle({ height: UIStyle.px(this.layout.totalHeight) });
                if (this._applyNavigation()) {
                    // The requested row, rather than an estimated neighbour,
                    // owns the viewport until its first real measurement.
                }
                else if (this._followingBottom) {
                    this._scrollToBottom();
                }
                else if (anchor !== null && this.layout.count) {
                    this._setScrollTop(this.layout.offsetAt(Math.min(index, this.layout.count - 1)) + anchor.offset);
                }

                this._publishWindow();
                this.refresh();
            }, { type: VariableType.RECORD, equals: (a, b) => a.count === b.count && Object.is(a.reset, b.reset) });
            owner.setStyle({ overflowY: `auto`, overflowX: `hidden`, overflowAnchor: `none`, display: `block`, minHeight: `0` });
            this.content = owner.addPanel(`${owner.safeName}VirtualContent`);
            this.content.setStyle({ position: `relative`, width: `100%`, height: `0px` });
            this._children = this.content.bindChildren(() => {
                const range = this._window.value;
                const end = Math.min(range.end, this.layout.count, count());
                const rows = [];
                for (let index = range.start; index < end; index++) {
                    const item = itemAt(index);
                    rows.push({ item, index, key: key(item, index), top: this.layout.offsetAt(index) });
                }

                // A keyboard control or text selection is real demand even when
                // scrolling moves that row outside the viewport. Retain only its
                // endpoints, never the entire span of history between them.
                const selection = owner.document.defaultView?.getSelection?.();
                for (const [child, previous] of this._rows) {
                    if (!child.element.contains(owner.document.activeElement) &&
                        !child.element.contains(selection?.anchorNode) && !child.element.contains(selection?.focusNode)) continue;
                    const index = this._indexOfKey === null ? previous.index : this._indexOfKey(previous.key);
                    if (!Number.isSafeInteger(index) || index < 0 || index >= this.layout.count || index >= range.start && index < end) continue;
                    const item = itemAt(index), currentKey = key(item,index);
                    if (Object.is(currentKey,previous.key)) rows.push({item,index,key:currentKey,top:this.layout.offsetAt(index)});
                }
                rows.sort((a,b)=>a.index-b.index);

                return rows;
            }, entry => {
                const child = create(entry.item, entry.index);
                if (!(child instanceof UIElement))
                    throw new TypeError(`Virtual row factories must return UIElements.`);

                child.own(() => {
                    this._observer?.unobserve(child.element);
                    this._rows.delete(child);
                });
                return child;
            }, {
                key: entry => entry.key,
                equals: view === null ? Object.is : (a, b) => a.length === b.length && a.every((entry, index) => {
                    const other = b[index];
                    return Object.is(entry.item, other.item) && Object.is(entry.key, other.key) && entry.index === other.index && entry.top === other.top;
                }),
                update: (child, entry) => {
                    child.setStyle({ position: `absolute`, top: UIStyle.px(entry.top), left: `0`, width: `100%`, boxSizing: `border-box`,
                        height: variableHeight ? `auto` : UIStyle.px(estimatedHeight), margin: `0` });
                    this._rows.set(child, entry);
                    if (variableHeight)
                        this._observer?.observe(child.element);

                    update?.(child, entry.item, entry.index);
                    if (variableHeight)
                        this.refresh();
                }
            });
        }
        get renderedCount() { return this._rows.size; }
        get visibleRange() {
            const { start, end } = this._window.value;
            return Object.freeze({ start, end });
        }
        activate = () => {
            if (this._active || this._disposed)
                return;

            this._active = true;
            this.owner.element.addEventListener(`scroll`, this._onScroll, { passive: true });
            this.owner.element.addEventListener(`focusin`, this._focusChanged);
            this.owner.element.addEventListener(`focusout`, this._focusChanged);
            this.owner.document.addEventListener(`selectionchange`, this._selectionChanged);
            const view = this.owner.document.defaultView;
            if (typeof view?.ResizeObserver === `function`) {
                this._observer = new view.ResizeObserver(this.refresh);
                this._observer.observe(this.owner.element);
                if (this.layout.variableHeight) {
                    for (const child of this._rows.keys()) {
                        this._observer.observe(child.element);
                    }
                }
            }
            else {
                view?.addEventListener(`resize`, this.refresh);
            }

            this.refresh();
        };
        get followingBottom() { return this._followingBottom; }
        captureAnchor() {
            const anchor = this._captureAnchor();
            return Object.freeze({...(anchor ?? {key:null,index:0,offset:0}),followingBottom:this._followingBottom});
        }
        restoreAnchor(anchor) {
            if (!anchor || !Number.isFinite(anchor.offset)) throw new TypeError(`Invalid virtual anchor.`);
            this._discardMeasurement();
            this._navigation = null;
            this._followingBottom = anchor.followingBottom === true;
            const resolved = this._indexOfKey?.(anchor.key);
            const index = Number.isSafeInteger(resolved) && resolved >= 0 ? resolved : anchor.index;
            if (this._followingBottom) this._scrollToBottom();
            else if (this.layout.count) this._setScrollTop(this.layout.offsetAt(Math.max(0,Math.min(this.layout.count-1,index)))+anchor.offset);
            this._publishWindow();
            this.refresh();
        }
        scrollToKey(key, options) {
            if (this._indexOfKey === null) throw new Error(`Key scrolling requires indexOfKey.`);
            const index = this._indexOfKey(key);
            if (!Number.isSafeInteger(index) || index < 0 || index >= this.layout.count) return false;
            this.scrollToIndex(index,options);
            return true;
        }
        _focusChanged = () => { this._revision++; this._publishWindow(); };
        _selectionChanged = () => {
            const selection = this.owner.document.defaultView?.getSelection?.();
            if (this.owner.element.contains(selection?.anchorNode) || this.owner.element.contains(selection?.focusNode) || this._hadSelection) {
                this._hadSelection = this.owner.element.contains(selection?.anchorNode) || this.owner.element.contains(selection?.focusNode);
                this._focusChanged();
            }
        };
        setFollowBottom(value) {
            if (typeof value !== `boolean`)
                throw new TypeError(`Follow-bottom mode must be boolean.`);

            this._discardMeasurement();
            this._navigation = null;
            this._followingBottom = value;
            if (value && this._active) {
                this._scrollToBottom();
                this._publishWindow();
            }

            this.refresh();
        }
        _scrollLimit() {
            return Math.max(0, this.layout.totalHeight - (this.owner.element.clientHeight || 0));
        }
        _setScrollTop(value) {
            const target = Math.min(this._scrollLimit(), Math.max(0, value));
            this.owner.element.scrollTop = target;
            this._expectedScrollTop = this.owner.element.scrollTop;
        }
        _scrollToBottom() { this._setScrollTop(this._scrollLimit()); }
        _navigationIndex() {
            const navigation = this._navigation;
            if (navigation === null)
                return null;

            const index = this._indexOfKey === null ? navigation.index : this._indexOfKey(navigation.key);
            if (!Number.isSafeInteger(index) || index < 0 || index >= Math.min(this.layout.count, this._count()) ||
                !Object.is(this._key(this._itemAt(index), index), navigation.key)) {
                this._navigation = null;
                return null;
            }

            return index;
        }
        _alignedTop(index, align) {
            const viewport = this.owner.element.clientHeight || 0;
            const height = this.layout.heightAt(index);
            const offset = align === `center` ? (viewport - height) / 2 : align === `end` ? viewport - height : 0;
            return this.layout.offsetAt(index) - offset;
        }
        _applyNavigation() {
            const index = this._navigationIndex();
            if (index === null)
                return false;

            this._setScrollTop(this._alignedTop(index, this._navigation.align));
            this._navigation.scrollTop = this.owner.element.scrollTop || 0;
            return true;
        }
        _anchorIndex(top) {
            let index = Math.min(this.layout.count - 1, this.layout.indexAt(top));
            // Browsers quantize scrollTop, while measured layout offsets retain
            // fractions of a CSS pixel. At a rounded boundary anchor the new row,
            // not the final fraction of the preceding row whose height may change.
            if (index + 1 < this.layout.count && this.layout.offsetAt(index + 1) - top <= 1)
                index++;
            return index;
        }
        _captureAnchor() {
            if (!this.layout.count)
                return null;

            const top = this.owner.element.scrollTop || 0;
            const index = this._anchorIndex(top);
            for (const entry of this._rows.values()) {
                if (entry.index === index) {
                    this._anchor = Object.freeze({ key: entry.key, index, offset: top - this.layout.offsetAt(index) });
                    this._anchorScrollTop = top;
                    return this._anchor;
                }
            }

            return this._anchor?.index === index ? this._anchor : null;
        }
        _onScroll = () => {
            const top = this.owner.element.scrollTop || 0;
            if (this._measurement !== null && this._measurement.scrollTop !== top)
                this._discardMeasurement();
            if (this._expectedScrollTop !== null && Math.abs(top - this._expectedScrollTop) < 1) {
                this._expectedScrollTop = null;
            }
            else {
                this._expectedScrollTop = null;
                this._navigation = null;
                const bottom = this._scrollLimit() - top <= 2;
                if (!bottom)
                    this._followingBottom = false;
                else if (this._followOnReachBottom)
                    this._followingBottom = true;
            }

            this._captureAnchor();
            this._publishWindow();
            this.refresh();
        };
        _discardMeasurement() {
            this._measurement = null;
            this.owner.scheduler?.cancel(this._commitMeasurement);
        }
        _initialRenderComplete(element) {
            if (element._available && !element._visibilityBinding._hasValue)
                return false;
            if (!element.isActive)
                return true;
            for (const binding of element._bindings.values())
                if (binding._reader !== null && !binding._hasValue)
                    return false;
            return element._children.every(child => this._initialRenderComplete(child));
        }
        refresh = () => {
            if (this._active && !this._disposed)
                this.owner.scheduler.measure(this._measure);
        };
        _measure = () => {
            if (!this._active)
                return;

            // A user can move the viewport before the browser delivers its scroll
            // event. Do not let a pending navigation reclaim that newer position.
            if (this._navigation !== null && Math.abs((this.owner.element.scrollTop || 0) - this._navigation.scrollTop) >= 1)
                this._navigation = null;

            const measurements = [];
            let awaitingInitialRender = false;
            if (this.layout.variableHeight) {
                for (const [child, entry] of this._rows) {
                    // A remounted row can be visible before its first value bindings
                    // write. Keep its keyed height until that content has rendered.
                    if (!this._initialRenderComplete(child)) {
                        awaitingInitialRender = true;
                        continue;
                    }
                    const height = child.element.getBoundingClientRect().height;
                    if (Number.isFinite(height) && height > 0)
                        measurements.push({ child, entry, height });
                }
            }

            const retryAfterWrites = awaitingInitialRender && this.owner.scheduler.hasPendingWork;
            this._measurement = { scrollTop: this.owner.element.scrollTop || 0, viewport: this.owner.element.clientHeight || 0,
                width:this.owner.element.clientWidth || 0, measurements };
            this.owner.scheduler.write(this._commitMeasurement);
            if (retryAfterWrites)
                this.owner.scheduler.afterFlush(this.refresh);
        };
        _commitMeasurement = () => {
            if (!this._active || this._measurement === null)
                return;

            const { scrollTop, viewport, width, measurements } = this._measurement;
            this._measurement = null;
            // A browser scroll event may arrive after this write phase. Never let
            // the earlier measurement restore a viewport the reader already left.
            if (this.owner.element.scrollTop !== scrollTop) {
                this._onScroll();
                return;
            }
            const anchor = this.layout.count ? this._anchorIndex(scrollTop) : 0;
            const within = scrollTop - this.layout.offsetAt(anchor);
            const navigationIndex = this._navigationIndex();
            let navigationMeasured = false;
            let changed = false;
            if (width > 0 && this._viewportWidth > 0 && width !== this._viewportWidth) {
                changed = this.layout.resetMeasurements();
                this._keyHeights.clear();
            }
            if (width > 0) this._viewportWidth = width;
            for (const { child, entry, height } of measurements) {
                if (this._rows.get(child) === entry && entry.index < this.layout.count) {
                    if (this.layout.setHeight(entry.index, height)) changed = true;
                    this._keyHeights.set(entry.key,height);
                    if (entry.index === navigationIndex && Object.is(entry.key, this._navigation?.key))
                        navigationMeasured = true;
                }
            }

            if (changed) {
                this._revision++;
                this.content.setStyle({ height: UIStyle.px(this.layout.totalHeight) });
            }

            if (this._applyNavigation()) {
                // All prefix measurements in this snapshot are now applied. Align
                // to the requested row once with its real, initially rendered size,
                // then return ownership to normal reading-anchor preservation.
                if (navigationMeasured)
                    this._navigation = null;
            }
            else if (this._followingBottom)
                this._scrollToBottom();
            else if (changed)
                this._setScrollTop(this.layout.offsetAt(anchor) + within);

            this._publishWindow(this.owner.element.scrollTop || 0, viewport);
            this._captureAnchor();
        };
        _publishWindow(scrollTop = this.owner.element.scrollTop || 0, viewport = this.owner.element.clientHeight || 0) {
            if (this._disposed)
                return;

            this.content?.setStyle({ height: UIStyle.px(this.layout.totalHeight) });
            const range = this.layout.range(scrollTop, viewport, this._overscan);
            const previous = this._window.value;
            if (previous.start !== range.start || previous.end !== range.end || previous.revision !== this._revision)
                this._window.value = Object.freeze({ start: range.start, end: range.end, revision: this._revision });
        }
        scrollToIndex(index, { align = `start` } = {}) {
            if (![`start`, `center`, `end`].includes(align))
                throw new TypeError(`Unknown virtual scroll alignment.`);

            const top = this._alignedTop(index, align);
            this._discardMeasurement();
            this._anchor = null;
            this._anchorScrollTop = null;
            this._followingBottom = false;
            this._setScrollTop(top);
            this._navigation = this.layout.variableHeight ? { key: this._key(this._itemAt(index), index), index, align,
                scrollTop: this.owner.element.scrollTop || 0 } : null;
            this._publishWindow();
            this.refresh();
        }
        resetMeasurements() {
            this._keyHeights.clear();
            if (this.layout.resetMeasurements()) {
                this._revision++;
                this._publishWindow();
            }

            this.refresh();
        }
        deactivate = () => {
            if (!this._active)
                return;

            this._active = false;
            this._navigation = null;
            this.owner.element.removeEventListener(`scroll`, this._onScroll);
            this.owner.element.removeEventListener(`focusin`, this._focusChanged);
            this.owner.element.removeEventListener(`focusout`, this._focusChanged);
            this.owner.document.removeEventListener(`selectionchange`, this._selectionChanged);
            this.owner.document.defaultView?.removeEventListener(`resize`, this.refresh);
            this._observer?.disconnect();
            this._observer = null;
            this.owner.scheduler?.cancel(this.refresh);
            this.owner.scheduler?.cancel(this._measure);
            this.owner.scheduler?.cancel(this._commitMeasurement);
            this._measurement = null;
        };
        dispose = () => {
            if (this._disposed)
                return;

            this.deactivate();
            this._navigation = null;
            this._disposed = true;
            this.owner._activeResources.delete(this);
            if (this.owner._virtualController === this)
                this.owner._virtualController = null;

            this._countBinding.dispose();
            this._children.dispose();
            this.content.dispose();
            this._rows.clear();
            this._keyHeights.clear();
        };
    };


    //Reactive keys are calculated only while visible. Asynchronous work starts
    //outside the graph and its results are checked again at the render boundary.
    let UIAsyncContent = class UIAsyncContent {
        constructor(owner, source, load, { type = source instanceof VariableBase ? source.valueType : undefined,
            apply, onLoading = null, onError = null, append = null, appendBatch = null, onDeactivate = null } = {}) {
            if (typeof load !== `function` || typeof apply !== `function` ||
                [onLoading, onError, append, appendBatch, onDeactivate].some(callback => callback !== null && typeof callback !== `function`))
                throw new TypeError(`Async UI requires a loader and apply callback.`);

            this.owner = owner;
            this._load = load;
            this._apply = apply;
            this._append = append;
            this._appendBatch = appendBatch;
            this._onDeactivate = onDeactivate;
            this._key = undefined;
            this._onLoading = onLoading;
            this._onError = onError;
            this._work = new WorkManager();
            this._job = null;
            this._generation = 0;
            this._disposed = false;
            this._active = false;
            this._pending = [];
            this._status = new StringVariable(`${owner.safeName}AsyncStatus`, `idle`);
            this.status = new StringDependentVariable(`${owner.safeName}AsyncState`, () => this.state);
            this.error = null;
            this._binding = owner.bind(`AsyncContent`, source, key => this._start(key), { type });
        }
        get state() { return this._status.value; }
        _valid(generation) {
            return this._active && !this._disposed && generation === this._generation;
        }
        _queue(generation, action, chunk = null) {
            if (!this._valid(generation))
                return;

            this._pending.push({ generation, action, chunk });
            this.owner.scheduler.write(this._flush);
        }
        _flush = () => {
            const pending = this._pending;
            this._pending = [];
            //Check the current reactive key as well as generation; a key may have
            //changed before the next render phase has started the replacement job.
            if (!this._active || this._binding._reader === null || !Object.is(this._binding._reader.value, this._key))
                return;

            const errors = [];
            let chunks = [];
            const apply = callback => {
                try {
                    callback();
                }
                catch (error) {
                    errors.push(error);
                }
            };
            const flushChunks = () => {
                if (chunks.length) {
                    const values = chunks;
                    chunks = [];
                    apply(() => this._appendBatch(values, this._key));
                }
            };
            for (const { generation, action, chunk } of pending) {
                if (!this._valid(generation))
                    continue;

                if (chunk !== null && this._appendBatch !== null) {
                    chunks.push(chunk.value);
                }
                else {
                    flushChunks();
                    apply(action);
                }
            }

            flushChunks();
            if (errors.length) {
                this.error = errors[0];
                this._status.value = `error`;
                apply(() => this._onError?.(this.error, this._key));
            }

            throwActionErrors(errors, `Asynchronous UI render failed.`);
        };
        _start(key) {
            if (!this._active || this._disposed)
                return;

            const generation = ++this._generation;
            this._key = key;
            this._pending = [];
            this.error = null;
            this._status.value = `loading`;
            this._onLoading?.(key);
            const job = this._work.start(`content`, async work => {
                const emit = value => {
                    if (!work.isCurrent)
                        return false;

                    this._queue(generation, () => (this._append ?? this._apply)(value, key), { value });
                    return true;
                };
                const result = await this._load(key, { signal: work.signal, emit, reportProgress: work.reportProgress });
                work.throwIfCancelled();
                if (result !== null && result !== undefined && typeof result[Symbol.asyncIterator] === `function`) {
                    for await (const value of result) {
                        work.throwIfCancelled();
                        emit(value);
                    }
                }
                else if (result !== undefined) {
                    this._queue(generation, () => this._apply(result, key));
                }

                return result;
            }, { replace: true });
            this._job = job;
            job.promise.then(() => this._queue(generation, () => { this._status.value = `ready`; }), error => {
                if (error.name === `AbortError` && !this._valid(generation))
                    return;

                this._queue(generation, () => {
                    this.error = error;
                    this._status.value = `error`;
                    this._onError?.(error, key);
                });
            });
        }
        activate = () => {
            if (!this._disposed)
                this._active = true;
        };
        deactivate = () => {
            if (!this._active)
                return;

            this._active = false;
            this._generation++;
            this._job?.cancel(`UI content hidden.`);
            this._job = null;
            this._pending = [];
            this.owner.scheduler?.cancel(this._flush);
            this._status.value = `idle`;
            this._onDeactivate?.();
        };
        dispose = () => {
            if (this._disposed)
                return;

            this.deactivate();
            this._disposed = true;
            this._binding.dispose();
            this._work.dispose();
            this.owner._activeResources.delete(this);
            if (this.owner._asyncController === this)
                this.owner._asyncController = null;
        };
    };

    let UIElementSize = class UIElementSize {
        constructor(owner, { ResizeObserver: Observer = owner.document.defaultView?.ResizeObserver } = {}) {
            this.owner = owner;
            this.width = new NumberVariable(`${owner.safeName}MeasuredWidth`, 0);
            this.height = new NumberVariable(`${owner.safeName}MeasuredHeight`, 0);
            this._Observer = Observer;
            this._observer = null;
            this._active = false;
            this._disposed = false;
            this._pending = null;
        }

        activate = () => {
            assertUIMutationAllowed();
            if (this._active || this._disposed)
                return;

            this._active = true;
            if (this._Observer) {
                this._observer = new this._Observer(this.refresh);
                this._observer.observe(this.owner.element);
            }
            else {
                this.owner.document.defaultView?.addEventListener(`resize`, this.refresh);
            }

            this.refresh();
        }
        refresh = () => {
            assertUIMutationAllowed();
            if (this._active)
                this.owner.scheduler.measure(this._measure);
        }
        _measure = () => {
            if (!this._active)
                return;

            const rect = this.owner.element.getBoundingClientRect();
            this._pending = { width: rect.width, height: rect.height };
            this.owner.scheduler.write(this._commit);
        }
        _commit = () => {
            if (!this._active || this._pending === null)
                return;

            const { width, height } = this._pending;
            this._pending = null;
            batch(() => {
                this.width.value = width;
                this.height.value = height;
            });
        }
        deactivate = () => {
            assertUIMutationAllowed();
            if (!this._active)
                return;

            this._active = false;
            this._observer?.disconnect();
            this._observer = null;
            this.owner.document.defaultView?.removeEventListener(`resize`, this.refresh);
            this.owner.scheduler.cancel(this._measure);
            this.owner.scheduler.cancel(this._commit);
            this._pending = null;
        }
        dispose = () => {
            assertUIMutationAllowed();
            if (this._disposed)
                return;

            this.deactivate();
            this._disposed = true;
            this.owner._activeResources.delete(this);
        }
    }

    let UITextFitter = class UITextFitter {
        constructor(owner, { min = 10, max = 40, steps = 10 } = {}) {
            if (![min, max].every(value => typeof value === `number` && Number.isFinite(value)) || min <= 0 || max < min)
                throw new Error(`Text fitting requires positive min <= max font sizes.`);

            if (!Number.isInteger(steps) || steps < 1 || steps > 20)
                throw new Error(`Text fitting steps must be an integer from 1 to 20.`);

            if (owner._children.length !== 0)
                throw new Error(`Fit the leaf text element, not its container.`);

            this.owner = owner;
            this.min = min;
            this.max = max;
            this.steps = steps;
            this._active = false;
            this._disposed = false;
            this._observer = null;
            this._running = false;
            this._lastWidth = -1;
            this._lastHeight = -1;
        }
        activate = () => {
            assertUIMutationAllowed();
            if (this._active || this._disposed)
                return;

            this._active = true;
            const Observer = this.owner.document.defaultView?.ResizeObserver;
            if (Observer) {
                this._observer = new Observer(this._onResize);
                this._observer.observe(this.owner.element);
            }

            this.owner.document.fonts?.addEventListener(`loadingdone`, this.refresh);
            this.refresh();
        }
        _onResize = () => {
            if (this._active && !this._running)
                this.owner.scheduler.measure(this._checkResize);
        }
        _checkResize = () => {
            if (!this._active)
                return;

            const element = this.owner.element;
            if (element.clientWidth !== this._lastWidth || element.clientHeight !== this._lastHeight)
                this.refresh();
        }
        refresh = () => {
            assertUIMutationAllowed();
            if (!this._active)
                return;

            this.owner.scheduler.cancel(this._measure);
            this.owner.scheduler.cancel(this._apply);
            this.owner.scheduler.write(this._begin);
        }
        _begin = () => {
            if (!this._active)
                return;

            this._running = true;
            this._low = this.min;
            this._high = this.max;
            this._best = this.min;
            this._current = this.max;
            this._step = 0;
            this.owner.element.style.fontSize = UIStyle.px(this._current);
            this.owner.scheduler.measure(this._measure);
        }
        _measure = () => {
            if (!this._active)
                return;

            const element = this.owner.element;
            this._lastWidth = element.clientWidth;
            this._lastHeight = element.clientHeight;
            if (this._lastWidth === 0 || this._lastHeight === 0) {
                this._running = false;
                return;
            }

            const fits = element.scrollWidth <= this._lastWidth && element.scrollHeight <= this._lastHeight;
            if (fits) {
                this._best = this._current;
                this._low = this._current;
            }
            else {
                this._high = this._current;
            }

            this._step++;
            this._running = this._step < this.steps && this._high - this._low > 0.25;
            this._current = this._running ? (this._low + this._high) / 2 : this._best;
            this.owner.scheduler.write(this._apply);
        }
        _apply = () => {
            if (!this._active)
                return;

            this.owner.element.style.fontSize = UIStyle.px(this._current);
            if (this._running)
                this.owner.scheduler.measure(this._measure);
        }
        deactivate = () => {
            assertUIMutationAllowed();
            if (!this._active)
                return;

            this._active = false;
            this._running = false;
            this._observer?.disconnect();
            this._observer = null;
            this.owner.document.fonts?.removeEventListener(`loadingdone`, this.refresh);
            for (const callback of [this._begin, this._measure, this._apply, this._checkResize]) {
                this.owner.scheduler.cancel(callback);
            }
        }
        dispose = () => {
            assertUIMutationAllowed();
            if (this._disposed)
                return;

            this.deactivate();
            this._disposed = true;
            this.owner._activeResources.delete(this);
            if (this.owner._fitter === this)
                this.owner._fitter = null;
        }
    }

    let UIButton = class UIButton extends UIElement {
        constructor(name, text, onClick = null, options = {}) {
            super(name, { ...options, tag: `button` });
            this.element.type = `button`;
            if (typeof text === `function` || text instanceof VariableBase) {
                this.bindText(text);
            }
            else {
                this.setText(text);
            }

            if (onClick !== null)
                this.on(`click`, onClick);
        }
    }

    let UIInputElement = class UIInputElement extends UIElement {
        constructor(name, { type = `text`, ...options } = {}) {
            super(name, { ...options, tag: `input` });
            this.element.type = type;
            this._inputConnections = new Map();
            this.own(() => this._inputConnections.clear());
        }

        bindValue = (variable, { parse = value => value, format = value => `${value ?? ``}`, event = `input`, onError = null } = {}) => {
            if (!(variable instanceof VariableBase) || variable instanceof DependentVariable)
                throw new Error(`Two-way input requires a writable variable.`);

            if (typeof parse !== `function` || typeof format !== `function` || (onError !== null && typeof onError !== `function`))
                throw new Error(`Input conversion callbacks must be functions.`);

            return this._connectInput(`value`, variable, () => parse(this.element.value), () => format(variable.value), event, onError);
        }
        bindChecked = (variable, { event = `change` } = {}) => {
            if (!(variable instanceof VariableBase) || variable instanceof DependentVariable)
                throw new Error(`Two-way checkbox input requires a writable variable.`);

            return this._connectInput(`checked`, variable, () => this.element.checked, () => Boolean(variable.value), event, null);
        }
        _connectInput(property, variable, read, getValue, event, onError) {
            this._assertAlive();
            this._inputConnections.get(property)?.dispose();
            const binding = this.bindProperty(property, getValue);
            const removeEvent = this.on(event, () => {
                try {
                    variable.value = read();
                }
                catch (error) {
                    if (onError === null)
                        throw error;

                    onError(error, this);
                }
            });
            const connection = {
                dispose: () => {
                    assertUIMutationAllowed();
                    removeEvent();
                    binding.dispose();
                    if (this._inputConnections.get(property) === connection)
                        this._inputConnections.delete(property);
                }
            };
            this._inputConnections.set(property, connection);
            return connection;
        }
    }

    let UIIcon = class UIIcon extends UIElement {
        constructor(name, source, { alt = ``, ...options } = {}) {
            super(name, { ...options, tag: `img` });
            this.element.alt = alt;
            this.bindProperty(`src`, source);
        }
    }

    let SimpleTextButton = class SimpleTextButton extends UIButton {
    }

    let SimpleIconButton = class SimpleIconButton extends UIElement {
        constructor(name, onClick, source, { label, ...options } = {}) {
            if (typeof label !== `string` || label.trim() === ``)
                throw new Error(`Icon buttons require an accessible label.`);

            super(name, { ...options, tag: `button` });
            this.element.type = `button`;
            this.element.setAttribute(`aria-label`, label);
            this.icon = this.add(new UIIcon(`${name}Icon`, source, { document: this.document, alt: `` }));
            this.on(`click`, onClick);
        }
    }

    let UIElementCanvas = class UIElementCanvas extends UIElement {
        constructor(name, options = {}) {
            super(name, { ...options, tag: `canvas` });
            this._sizeRevision = new IntegerVariable(`${this.safeName}CanvasRevision`, 0);
        }

        getContext = (type = `2d`, options) => {
            this._assertAlive();
            const context = this.element.getContext(type, options);
            if (context === null)
                throw new Error(`Canvas context ${type} is unavailable.`);

            return context;
        }
        bindSize = (width, height, { pixelRatio = 1 } = {}) => {
            const getWidth = uiNumberCalculation(width, true);
            const getHeight = uiNumberCalculation(height, true);
            const getRatio = uiNumberCalculation(pixelRatio, true);
            return this.bind(`CanvasSize`, () => {
                const ratio = getRatio();
                if (ratio <= 0)
                    throw new Error(`Canvas pixel ratio must be positive.`);

                return { width: getWidth(), height: getHeight(), ratio };
            }, size => {
                const width = Math.round(size.width * size.ratio);
                const height = Math.round(size.height * size.ratio);
                this.setStyle({ width: UIStyle.px(size.width), height: UIStyle.px(size.height) });
                if (this.element.width !== width || this.element.height !== height) {
                    this.element.width = width;
                    this.element.height = height;
                    this._sizeRevision.value = this._sizeRevision.value === Number.MAX_SAFE_INTEGER ? 0 : this._sizeRevision.value + 1;
                }
            }, { type: VariableType.RECORD, equals: (a, b) => a.width === b.width && a.height === b.height && a.ratio === b.ratio });
        }
        bindDraw = (source, draw, { type = `2d`, contextOptions } = {}) => {
            if (typeof draw !== `function`)
                throw new Error(`Canvas draw must be a function.`);

            const calculate = uiCalculation(source);
            return this.bind(`CanvasDraw`, () => ({ state: calculate(), revision: this._sizeRevision.value }), value => draw(this.getContext(type, contextOptions), value.state, this), { type: VariableType.RECORD });
        }
    }

    let PopupButtonInfo = class PopupButtonInfo {
        constructor(text, onClick = null, { closeWhenClicked = true } = {}) {
            if (typeof text !== `string` || (onClick !== null && typeof onClick !== `function`))
                throw new Error(`Popup button requires text and an optional callback.`);

            this.text = text;
            this.onClick = onClick;
            this.closeWhenClicked = closeWhenClicked;
        }
    }

    let Popup = class Popup extends UIElement {
        constructor(name, title, message, { buttons = [new PopupButtonInfo(`Close`)], modal = true, ...options } = {}) {
            super(name, { ...options, tag: `dialog`, shown: false });
            this.modal = Boolean(modal);
            this._previousFocus = null;
            this.title = this.addText(`${name}Title`, title, { tag: `h2` });
            this.message = this.addText(`${name}Message`, message, { tag: `p` });
            this.buttonPanel = this.addPanel(`${name}Buttons`).makeRow({ gap: 8 });
            this.element.setAttribute(`aria-labelledby`, this.title.element.id);
            this.element.setAttribute(`aria-describedby`, this.message.element.id);
            this.buttons = buttons.map((info, index) => {
                if (!(info instanceof PopupButtonInfo))
                    throw new Error(`Popup buttons must be PopupButtonInfo values.`);

                return this.buttonPanel.addButton(`${name}Button${index}`, info.text, event => {
                    info.onClick?.(event, this);
                    if (info.closeWhenClicked)
                        this.hide();
                });
            });
            this.on(`cancel`, event => {
                event.preventDefault();
                this.hide();
            });
            this.on(`close`, () => this.hide());
        }

        open = (target = this.document.body) => {
            this._assertAlive();
            this._previousFocus = this.document.activeElement;
            if (this.parent === null)
                this.mount(target);

            this.show();
            return this;
        }
        _activeChanged(active) {
            if (active) {
                if (this.element.open)
                    return;

                if (this.modal && typeof this.element.showModal === `function`) {
                    this.element.showModal();
                }
                else if (typeof this.element.show === `function`) {
                    this.element.show();
                }
                else {
                    this.element.open = true;
                    this.element.setAttribute(`role`, `dialog`);
                    this.element.setAttribute(`aria-modal`, `${this.modal}`);
                    this.buttons[0]?.element.focus();
                }
            }
            else {
                if (typeof this.element.close === `function`) {
                    this.element.close();
                }
                else {
                    this.element.open = false;
                }

                if (this._previousFocus?.isConnected)
                    this._previousFocus.focus();
            }
        }
    }

    let InfoPopup = class InfoPopup extends Popup {
    }

    let SlideAnimation = class SlideAnimation {
        constructor(owner, { axis = `x`, fromStart = true, duration = 200, easing = `ease-out`, reducedMotion = null } = {}) {
            if (!(owner instanceof UIElement) || owner.isDisposed)
                throw new Error(`Animation requires a live UIElement.`);

            if (axis !== `x` && axis !== `y`)
                throw new Error(`Slide axis must be x or y.`);

            if (typeof duration !== `number` || !Number.isFinite(duration) || duration < 0)
                throw new Error(`Animation duration must be non-negative milliseconds.`);

            this.owner = owner;
            this.axis = axis;
            this.fromStart = Boolean(fromStart);
            this.duration = duration;
            this.easing = easing;
            this.reducedMotion = reducedMotion;
            this._animation = null;
            this._resolve = null;
            this._disposed = false;
            owner._ownActive(this);
        }

        activate = () => {
        }
        show = () => this._play(true);
        hide = () => this._play(false);
        _play(showing) {
            assertUIMutationAllowed();
            if (this._disposed || this.owner.isDisposed)
                throw new Error(`Animation is disposed.`);

            if (!this.owner.isMounted)
                throw new Error(`Mount the element before animating it.`);

            this.cancel();
            this._showing = showing;
            if (showing)
                this.owner.show();

            const completed = new Promise(resolve => { this._resolve = resolve; });
            this.owner.scheduler.afterFlush(this._start);
            return completed;
        }
        _start = () => {
            if (this._resolve === null)
                return;

            if (!this.owner.isActive) {
                this._finish(!this._showing);
                return;
            }

            const reduced = this.reducedMotion ?? this.owner.document.defaultView?.matchMedia?.(`(prefers-reduced-motion: reduce)`).matches ?? false;
            if (reduced || this.duration === 0 || typeof this.owner.element.animate !== `function`) {
                this._finish(true);
                return;
            }

            const offset = `${this.fromStart ? `-` : ``}100%`;
            const hidden = this.axis === `x` ? `${offset} 0` : `0 ${offset}`;
            const frames = this._showing ? [{ translate: hidden }, { translate: `0 0` }] : [{ translate: `0 0` }, { translate: hidden }];
            this._animation = this.owner.element.animate(frames, { duration: this.duration, easing: this.easing, fill: `forwards` });
            this._animation.onfinish = () => this._finish(true);
            this._animation.oncancel = () => this._finish(false);
        }
        _finish(completed) {
            const resolve = this._resolve;
            this._resolve = null;
            if (completed && !this._showing) {
                this.owner.hide();
            }
            else {
                this._cancelBrowserAnimation();
            }

            resolve?.(completed);
        }
        _cancelBrowserAnimation() {
            const animation = this._animation;
            this._animation = null;
            if (animation !== null) {
                animation.onfinish = null;
                animation.oncancel = null;
                animation.cancel();
            }
        }
        cancel = () => {
            assertUIMutationAllowed();
            this.owner.scheduler?.cancel(this._start);
            this._cancelBrowserAnimation();
            const resolve = this._resolve;
            this._resolve = null;
            resolve?.(false);
        }
        deactivate = () => this.cancel();
        dispose = () => {
            assertUIMutationAllowed();
            if (this._disposed)
                return;

            this.cancel();
            this._disposed = true;
            this.owner._activeResources.delete(this);
        }
    }

    let SlideAnimationHorizontal = class SlideAnimationHorizontal extends SlideAnimation {
        constructor(owner, fromLeft = true, options = {}) {
            super(owner, { ...options, axis: `x`, fromStart: fromLeft });
        }
    }
    let SlideAnimationVertical = class SlideAnimationVertical extends SlideAnimation {
        constructor(owner, fromTop = true, options = {}) {
            super(owner, { ...options, axis: `y`, fromStart: fromTop });
        }
    }

    let Device = class Device {
        constructor({ window: windowObject = globalThis.window } = {}) {
            if (!windowObject || typeof windowObject.addEventListener !== `function`)
                throw new Error(`Device requires a window.`);

            this.window = windowObject;
            this.width = new NumberVariable(`DeviceWidth`, 0);
            this.height = new NumberVariable(`DeviceHeight`, 0);
            this.pixelRatio = new NumberVariable(`DevicePixelRatio`, 1);
            this.reducedMotion = new BooleanVariable(`DeviceReducedMotion`, false);
            this.coarsePointer = new BooleanVariable(`DeviceCoarsePointer`, false);
            this.canHover = new BooleanVariable(`DeviceCanHover`, false);
            this._media = [];
            this._started = false;
            this._disposed = false;
        }

        start = () => {
            assertUIMutationAllowed();
            if (this._disposed)
                throw new Error(`Device is disposed.`);

            if (this._started)
                return this;

            this._started = true;
            this.window.addEventListener(`resize`, this.refresh);
            this.window.visualViewport?.addEventListener(`resize`, this.refresh);
            for (const [query, variable] of [[`(prefers-reduced-motion: reduce)`, this.reducedMotion], [`(pointer: coarse)`, this.coarsePointer], [`(hover: hover)`, this.canHover]]) {
                const media = this.window.matchMedia?.(query);
                if (media) {
                    media.addEventListener(`change`, this.refresh);
                    this._media.push({ media, variable });
                }
            }

            this.refresh();
            return this;
        }
        refresh = () => {
            assertUIMutationAllowed();
            if (!this._started)
                return;

            batch(() => {
                this.width.value = this.window.innerWidth;
                this.height.value = this.window.innerHeight;
                this.pixelRatio.value = this.window.devicePixelRatio || 1;
                for (const { media, variable } of this._media) {
                    variable.value = media.matches;
                }
            });
        }
        fitRectangle = (aspect = null) => {
            if (aspect !== null && (typeof aspect !== `number` || !Number.isFinite(aspect) || aspect <= 0))
                throw new Error(`Aspect ratio must be a positive number or null.`);

            return new DynamicRectangle(`Viewport`, {
                left: () => aspect === null ? 0 : (this.width.value - Math.min(this.width.value, this.height.value * aspect)) / 2,
                top: () => aspect === null ? 0 : (this.height.value - Math.min(this.height.value, this.width.value / aspect)) / 2,
                width: () => aspect === null ? this.width.value : Math.min(this.width.value, this.height.value * aspect),
                height: () => aspect === null ? this.height.value : Math.min(this.height.value, this.width.value / aspect)
            });
        }
        stop = () => {
            assertUIMutationAllowed();
            if (!this._started)
                return;

            this._started = false;
            this.window.removeEventListener(`resize`, this.refresh);
            this.window.visualViewport?.removeEventListener(`resize`, this.refresh);
            for (const { media } of this._media) {
                media.removeEventListener(`change`, this.refresh);
            }

            this._media.length = 0;
        }
        dispose = () => {
            assertUIMutationAllowed();
            if (this._disposed)
                return;

            this.stop();
            this._disposed = true;
        }
    }

    const UI = {};
    Object.defineProperties(UI, {
        Element: { enumerable: true, get: () => UIElement, set: value => { UIElement = value; } },
        UIElement: { enumerable: true, get: () => UIElement, set: value => { UIElement = value; } },
        UIElementBase: { enumerable: true, get: () => UIElement, set: value => { UIElement = value; } },
        Panel: { enumerable: true, get: () => UIElementDiv, set: value => { UIElementDiv = value; } },
        UIElementDiv: { enumerable: true, get: () => UIElementDiv, set: value => { UIElementDiv = value; } },
        Button: { enumerable: true, get: () => UIButton, set: value => { UIButton = value; } },
        Input: { enumerable: true, get: () => UIInputElement, set: value => { UIInputElement = value; } },
        UIInputElement: { enumerable: true, get: () => UIInputElement, set: value => { UIInputElement = value; } },
        Icon: { enumerable: true, get: () => UIIcon, set: value => { UIIcon = value; } },
        SimpleTextButton: { enumerable: true, get: () => SimpleTextButton, set: value => { SimpleTextButton = value; } },
        SimpleIconButton: { enumerable: true, get: () => SimpleIconButton, set: value => { SimpleIconButton = value; } },
        Canvas: { enumerable: true, get: () => UIElementCanvas, set: value => { UIElementCanvas = value; } },
        UIElementCanvas: { enumerable: true, get: () => UIElementCanvas, set: value => { UIElementCanvas = value; } },
        Popup: { enumerable: true, get: () => Popup, set: value => { Popup = value; } },
        InfoPopup: { enumerable: true, get: () => InfoPopup, set: value => { InfoPopup = value; } },
        PopupButtonInfo: { enumerable: true, get: () => PopupButtonInfo, set: value => { PopupButtonInfo = value; } },
        SlideAnimation: { enumerable: true, get: () => SlideAnimation, set: value => { SlideAnimation = value; } },
        SlideAnimationHorizontal: { enumerable: true, get: () => SlideAnimationHorizontal, set: value => { SlideAnimationHorizontal = value; } },
        SlideAnimationVertical: { enumerable: true, get: () => SlideAnimationVertical, set: value => { SlideAnimationVertical = value; } },
        VirtualList: { enumerable: true, get: () => UIVirtualList, set: value => { UIVirtualList = value; } },
        VirtualListLayout: { enumerable: true, get: () => VirtualListLayout, set: value => { VirtualListLayout = value; } },
        AsyncContent: { enumerable: true, get: () => UIAsyncContent, set: value => { UIAsyncContent = value; } },
        Binding: { enumerable: true, get: () => UIBinding, set: value => { UIBinding = value; } },
        patchMarkup: { enumerable: true, get: () => patchMarkup, set: value => { patchMarkup = value; } },
        RenderScheduler: { enumerable: true, get: () => RenderScheduler, set: value => { RenderScheduler = value; } },
        Style: { enumerable: true, value: UIStyle }
    });


    //A small data-schema vocabulary for programs and content authors. Validation
    //never evaluates authored expressions or mutates the input. Issues use JSON
    //pointer paths and stable codes, so editors and coding agents can locate errors.
    const schemaPointer=(path,key)=>path+"/"+String(key).replaceAll("~","~0").replaceAll("/","~1");
    const isSchemaRecord=value=>value!==null&&typeof value==="object"&&!Array.isArray(value)&&[Object.prototype,null].includes(Object.getPrototypeOf(value));
    const schemaPrimitiveEquals=(a,b)=>Object.is(a,b);
    let DataSchema=class DataSchema{
        constructor(schema,{maxIssues=100,maxDepth=128}={}){
            if(!Number.isSafeInteger(maxIssues)||maxIssues<1||!Number.isSafeInteger(maxDepth)||maxDepth<1)throw TypeError("Invalid schema validation limits.");
            this.maxIssues=maxIssues;this.maxDepth=maxDepth;
            //Clone the schema, preserving callback-free authored data only.
            this.schema=ownSnapshotValue(schema);
            this._check(this.schema,new Set(),0);
        }
        _check(schema,seen,depth){
            if(!isSchemaRecord(schema)||depth>this.maxDepth||seen.has(schema))throw TypeError("Schema nodes must be acyclic records.");
            seen.add(schema);
            const allowed=new Set(["type","properties","required","additionalProperties","items","minItems","maxItems","uniqueItems","minLength","maxLength","minimum","maximum","enum","const","oneOf","anyOf","ref","description"]);
            for(const key of Object.keys(schema))if(!allowed.has(key))throw Error("Unknown schema keyword: "+key);
            if(schema.type!==undefined&&!["object","array","string","number","integer","boolean","null","any"].includes(schema.type))throw Error("Unknown schema type: "+schema.type);
            if(schema.properties!==undefined){if(!isSchemaRecord(schema.properties))throw TypeError("properties must be a record.");for(const child of Object.values(schema.properties))this._check(child,seen,depth+1);}
            if(schema.required!==undefined&&(!Array.isArray(schema.required)||new Set(schema.required).size!==schema.required.length||schema.required.some(key=>typeof key!=="string")))throw TypeError("required must list distinct strings.");
            if(schema.additionalProperties!==undefined&&typeof schema.additionalProperties!=="boolean")this._check(schema.additionalProperties,seen,depth+1);
            if(schema.items!==undefined)this._check(schema.items,seen,depth+1);
            for(const key of ["minItems","maxItems","minLength","maxLength"])if(schema[key]!==undefined&&(!Number.isSafeInteger(schema[key])||schema[key]<0))throw TypeError("Invalid "+key);
            for(const [min,max] of [["minItems","maxItems"],["minLength","maxLength"],["minimum","maximum"]])if(schema[min]!==undefined&&schema[max]!==undefined&&schema[min]>schema[max])throw Error("Invalid schema range.");
            for(const key of ["minimum","maximum"])if(schema[key]!==undefined&&!Number.isFinite(schema[key]))throw TypeError("Invalid "+key);
            if(schema.uniqueItems!==undefined&&typeof schema.uniqueItems!=="boolean")throw TypeError("uniqueItems must be boolean.");
            if(schema.enum!==undefined&&(!Array.isArray(schema.enum)||!schema.enum.length||schema.enum.some(v=>v!==null&&!["string","boolean","number"].includes(typeof v))))throw TypeError("enum must list primitive values.");
            if(Object.hasOwn(schema,"const")&&schema.const!==null&&!["string","boolean","number"].includes(typeof schema.const))throw TypeError("const must be a primitive value.");
            if(schema.ref!==undefined&&(typeof schema.ref!=="string"||!schema.ref))throw TypeError("ref must name a reference domain.");
            for(const key of ["oneOf","anyOf"])if(schema[key]!==undefined){
                if(!Array.isArray(schema[key])||!schema[key].length)throw TypeError(key+" must contain schema nodes.");
                for(const child of schema[key])this._check(child,seen,depth+1);
            }
            seen.delete(schema);
        }
        validate(value,{references=null,path=""}={}){
            const issues=[],ancestors=new Set();
            const add=(target,path,code,message)=>{if(target.length<this.maxIssues)target.push(Object.freeze({path,code,message}));};
            const visit=(schema,item,p,target,depth)=>{
                if(target.length>=this.maxIssues)return;
                if(depth>this.maxDepth){add(target,p,"depth","Value nesting exceeds limit.");return;}
                const type=schema.type??"any";
                const match=type==="any"||type==="null"&&item===null||type==="array"&&Array.isArray(item)||type==="object"&&isSchemaRecord(item)||
                    type==="string"&&typeof item==="string"||type==="boolean"&&typeof item==="boolean"||type==="number"&&typeof item==="number"&&Number.isFinite(item)||
                    type==="integer"&&Number.isSafeInteger(item);
                if(!match){add(target,p,"type","Expected "+type+".");return;}
                if(Object.hasOwn(schema,"const")&&!schemaPrimitiveEquals(item,schema.const))add(target,p,"const","Expected the declared constant.");
                if(schema.enum&&!schema.enum.some(candidate=>schemaPrimitiveEquals(item,candidate)))add(target,p,"enum","Value is not in the allowed set.");
                if(schema.ref!==undefined){
                    if(typeof item!=="string"||typeof references!=="function"||references(schema.ref,item)!==true)
                        add(target,p,"reference","Unknown "+schema.ref+" reference: "+String(item)+".");
                }
                if(typeof item==="number"){
                    if(!Number.isFinite(item))add(target,p,"finite","Number must be finite.");
                    if(schema.minimum!==undefined&&item<schema.minimum)add(target,p,"minimum","Value is below "+schema.minimum+".");
                    if(schema.maximum!==undefined&&item>schema.maximum)add(target,p,"maximum","Value is above "+schema.maximum+".");
                }
                if(typeof item==="string"){
                    if(schema.minLength!==undefined&&item.length<schema.minLength)add(target,p,"minLength","String is too short.");
                    if(schema.maxLength!==undefined&&item.length>schema.maxLength)add(target,p,"maxLength","String is too long.");
                }
                for(const kind of ["oneOf","anyOf"])if(schema[kind]){
                    let successes=0;const alternatives=[];
                    for(const child of schema[kind]){const local=[];visit(child,item,p,local,depth+1);if(!local.length)successes++;else alternatives.push(local);}
                    if(kind==="oneOf"?successes!==1:successes===0){add(target,p,kind,"Value does not match "+(kind==="oneOf"?"exactly one":"any")+" allowed alternative.");if(successes===0){const closest=alternatives.sort((a,b)=>a.length-b.length)[0]??[];for(const issue of closest)add(target,issue.path,issue.code,issue.message);}}
                }
                if(item!==null&&typeof item==="object"){
                    if(ancestors.has(item)){add(target,p,"cycle","Cyclic data is not supported.");return;}
                    ancestors.add(item);
                    if(Array.isArray(item)){
                        if(schema.minItems!==undefined&&item.length<schema.minItems)add(target,p,"minItems","Array has too few entries.");
                        if(schema.maxItems!==undefined&&item.length>schema.maxItems)add(target,p,"maxItems","Array has too many entries.");
                        if(schema.uniqueItems){
                            //Invalid data is reported below; uniqueness must not throw
                            //before nested validation has located the invalid entry.
                            const keys=new Set();let duplicate=false;
                            for(const value of item){try{const key=JSON.stringify(SnapshotCodec.encodeValue(value));if(keys.has(key))duplicate=true;keys.add(key);}catch{}}
                            if(duplicate)add(target,p,"uniqueItems","Array contains duplicate entries.");
                        }
                        for(let i=0;i<item.length&&target.length<this.maxIssues;i++){if(!Object.hasOwn(item,i))add(target,schemaPointer(p,i),"missing","Sparse arrays are not supported.");else visit(schema.items??{type:"any"},item[i],schemaPointer(p,i),target,depth+1);}
                    }else if(isSchemaRecord(item)){
                        for(const key of schema.required??[])if(!Object.hasOwn(item,key))add(target,schemaPointer(p,key),"required","Required field is missing.");
                        for(const key of Object.keys(item)){
                            if(target.length>=this.maxIssues)break;
                            const child=Object.hasOwn(schema.properties??{},key)?schema.properties[key]:schema.additionalProperties;
                            if(child===false)add(target,schemaPointer(p,key),"additionalProperties","Unknown field.");
                            else visit(isSchemaRecord(child)?child:{type:"any"},item[key],schemaPointer(p,key),target,depth+1);
                        }
                    }else add(target,p,"data","Expected plain data, not a runtime object.");
                    ancestors.delete(item);
                }else if(item!==null&&!["string","number","boolean"].includes(typeof item))add(target,p,"data","Expected serializable data.");
            };
            visit(this.schema,value,path,issues,0);
            return Object.freeze({valid:issues.length===0,issues:Object.freeze(issues)});
        }
        assert(value,options){
            const result=this.validate(value,options);
            if(!result.valid)throw new DataValidationError(result.issues);
            return value;
        }
    };
    let DataValidationError=class DataValidationError extends Error{
        constructor(issues){
            super(issues.map(issue=>(issue.path||"/")+": "+issue.message).join("\n"));
            this.name="DataValidationError";
            this.issues=Object.freeze([...issues]);
        }
    };


    if (globalThis.ReactionForge !== undefined)
        throw new Error(`ReactionForge has already been loaded.`);

    const ReactionForge = {};

    //Live bindings allow mods to replace classes used by subsequent internal code.
    Object.defineProperties(ReactionForge, {
        ReactiveObject: { enumerable: true, get: () => ReactiveObject, set: value => { ReactiveObject = value; } },
        StatModifier: { enumerable: true, get: () => StatModifier, set: value => { StatModifier = value; } },
        ModifierCollection: { enumerable: true, get: () => ModifierCollection, set: value => { ModifierCollection = value; } },
        ModifiedVariable: { enumerable: true, get: () => ModifiedVariable, set: value => { ModifiedVariable = value; } },
        OrderedHooks: { enumerable: true, get: () => OrderedHooks, set: value => { OrderedHooks = value; } },
        Command: { enumerable: true, get: () => Command, set: value => { Command = value; } },
        AssetManager: { enumerable: true, get: () => AssetManager, set: value => { AssetManager = value; } },
        ModManifest: { enumerable: true, get: () => ModManifest, set: value => { ModManifest = value; } },
        MemoryModStore: { enumerable: true, get: () => MemoryModStore, set: value => { MemoryModStore = value; } },
        IndexedDBModStore: { enumerable: true, get: () => IndexedDBModStore, set: value => { IndexedDBModStore = value; } },
        ModManager: { enumerable: true, get: () => ModManager, set: value => { ModManager = value; } },
        ModIoProvider: { enumerable: true, get: () => ModIoProvider, set: value => { ModIoProvider = value; } },
        DataSchema: { enumerable: true, get: () => DataSchema, set: value => { DataSchema = value; } },
        DataValidationError: { enumerable: true, get: () => DataValidationError, set: value => { DataValidationError = value; } },
        ValueVariable: { enumerable: true, get: () => ValueVariable, set: value => { ValueVariable = value; } },
        BigNumberVariable: { enumerable: true, get: () => BigNumberVariable, set: value => { BigNumberVariable = value; } },
        ColorVariable: { enumerable: true, get: () => ColorVariable, set: value => { ColorVariable = value; } },
        IntegerVariable: { enumerable: true, get: () => IntegerVariable, set: value => { IntegerVariable = value; } },
        NumberVariable: { enumerable: true, get: () => NumberVariable, set: value => { NumberVariable = value; } },
        FractionVariable: { enumerable: true, get: () => FractionVariable, set: value => { FractionVariable = value; } },
        BooleanVariable: { enumerable: true, get: () => BooleanVariable, set: value => { BooleanVariable = value; } },
        StringVariable: { enumerable: true, get: () => StringVariable, set: value => { StringVariable = value; } },
        PointVariable: { enumerable: true, get: () => PointVariable, set: value => { PointVariable = value; } },
        IntegerDependentVariable: { enumerable: true, get: () => IntegerDependentVariable, set: value => { IntegerDependentVariable = value; } },
        NumberDependentVariable: { enumerable: true, get: () => NumberDependentVariable, set: value => { NumberDependentVariable = value; } },
        FractionDependentVariable: { enumerable: true, get: () => FractionDependentVariable, set: value => { FractionDependentVariable = value; } },
        BigNumberDependentVariable: { enumerable: true, get: () => BigNumberDependentVariable, set: value => { BigNumberDependentVariable = value; } },
        BooleanDependentVariable: { enumerable: true, get: () => BooleanDependentVariable, set: value => { BooleanDependentVariable = value; } },
        StringDependentVariable: { enumerable: true, get: () => StringDependentVariable, set: value => { StringDependentVariable = value; } },
        ColorDependentVariable: { enumerable: true, get: () => ColorDependentVariable, set: value => { ColorDependentVariable = value; } },
        PointDependentVariable: { enumerable: true, get: () => PointDependentVariable, set: value => { PointDependentVariable = value; } },
        LevelCurveBase: { enumerable: true, get: () => LevelCurveBase, set: value => { LevelCurveBase = value; } },
        FormulaLevelCurve: { enumerable: true, get: () => FormulaLevelCurve, set: value => { FormulaLevelCurve = value; } },
        TableLevelCurve: { enumerable: true, get: () => TableLevelCurve, set: value => { TableLevelCurve = value; } },
        IncrementalLevelCurve: { enumerable: true, get: () => IncrementalLevelCurve, set: value => { IncrementalLevelCurve = value; } },
        TransactionRollbackError: { enumerable: true, get: () => TransactionRollbackError, set: value => { TransactionRollbackError = value; } },
        TransactionCommitError: { enumerable: true, get: () => TransactionCommitError, set: value => { TransactionCommitError = value; } },
        SnapshotCodec: { enumerable: true, get: () => SnapshotCodec, set: value => { SnapshotCodec = value; } },
        OrderedCommitQueue: { enumerable: true, get: () => OrderedCommitQueue, set: value => { OrderedCommitQueue = value; } },
        WriteNotCommittedError: { enumerable: true, get: () => WriteNotCommittedError, set: value => { WriteNotCommittedError = value; } },
        PersistenceBlockedError: { enumerable: true, get: () => PersistenceBlockedError, set: value => { PersistenceBlockedError = value; } },
        SnapshotActionPersistenceAdapter: { enumerable: true, get: () => SnapshotActionPersistenceAdapter, set: value => { SnapshotActionPersistenceAdapter = value; } },
        PersistentActionRunner: { enumerable: true, get: () => PersistentActionRunner, set: value => { PersistentActionRunner = value; } },
        SnapshotPersistence: { enumerable: true, get: () => SnapshotPersistence, set: value => { SnapshotPersistence = value; } },
        MemorySnapshotStore: { enumerable: true, get: () => MemorySnapshotStore, set: value => { MemorySnapshotStore = value; } },
        IndexedDBSnapshotStore: { enumerable: true, get: () => IndexedDBSnapshotStore, set: value => { IndexedDBSnapshotStore = value; } },
        WorkerSnapshotStore: { enumerable: true, get: () => WorkerSnapshotStore, set: value => { WorkerSnapshotStore = value; } },
        DefinitionRegistry: { enumerable: true, get: () => DefinitionRegistry, set: value => { DefinitionRegistry = value; } },
        InstanceRegistry: { enumerable: true, get: () => InstanceRegistry, set: value => { InstanceRegistry = value; } },
        RegistryReference: { enumerable: true, get: () => RegistryReference, set: value => { RegistryReference = value; } },
        SeededRandom: { enumerable: true, get: () => SeededRandom, set: value => { SeededRandom = value; } },
        EventTimeline: { enumerable: true, get: () => EventTimeline, set: value => { EventTimeline = value; } },
        WorkPool: { enumerable: true, get: () => WorkPool, set: value => { WorkPool = value; } },
        WorkManager: { enumerable: true, get: () => WorkManager, set: value => { WorkManager = value; } },
        WorkJob: { enumerable: true, get: () => WorkJob, set: value => { WorkJob = value; } },
        WorkerClient: { enumerable: true, get: () => WorkerClient, set: value => { WorkerClient = value; } },
        WorkerServer: { enumerable: true, get: () => WorkerServer, set: value => { WorkerServer = value; } },
        WorkerTransfer: { enumerable: true, get: () => WorkerTransfer, set: value => { WorkerTransfer = value; } },
        VirtualListLayout: { enumerable: true, get: () => VirtualListLayout, set: value => { VirtualListLayout = value; } },
        ChangeJournal: { enumerable: true, get: () => ChangeJournal, set: value => { ChangeJournal = value; } },
        SnapshotHelper: { enumerable: true, get: () => SnapshotHelper, set: value => { SnapshotHelper = value; } },
        SnapshotGroup: { enumerable: true, get: () => SnapshotGroup, set: value => { SnapshotGroup = value; } },
        StateSnapshot: { enumerable: true, get: () => StateSnapshot, set: value => { StateSnapshot = value; } },
        SnapshotManager: { enumerable: true, get: () => SnapshotManager, set: value => { SnapshotManager = value; } },
        Resource: { enumerable: true, get: () => Resource, set: value => { Resource = value; } },
        Requirement: { enumerable: true, get: () => Requirement, set: value => { Requirement = value; } },
        Effect: { enumerable: true, get: () => Effect, set: value => { Effect = value; } },
        Scope: { enumerable: true, get: () => Scope, set: value => { Scope = value; } },
        ReactiveCollectionView: { enumerable: true, get: () => ReactiveCollectionView, set: value => { ReactiveCollectionView = value; } },
        ReactiveCollectionBase: { enumerable: true, get: () => ReactiveCollectionBase, set: value => { ReactiveCollectionBase = value; } },
        ReactiveList: { enumerable: true, get: () => ReactiveList, set: value => { ReactiveList = value; } },
        ReactiveMap: { enumerable: true, get: () => ReactiveMap, set: value => { ReactiveMap = value; } },
        ReactiveDocument: { enumerable: true, get: () => ReactiveDocument, set: value => { ReactiveDocument = value; } },
        DocumentCollectionView: { enumerable: true, get: () => DocumentCollectionView, set: value => { DocumentCollectionView = value; } },
        Reaction: { enumerable: true, get: () => Reaction, set: value => { Reaction = value; } },
        ReactiveSet: { enumerable: true, get: () => ReactiveSet, set: value => { ReactiveSet = value; } },
        AggregateVariable: { enumerable: true, get: () => AggregateVariable, set: value => { AggregateVariable = value; } },
        SumVariable: { enumerable: true, get: () => SumVariable, set: value => { SumVariable = value; } },
        ProductVariable: { enumerable: true, get: () => ProductVariable, set: value => { ProductVariable = value; } },
        Queue: { enumerable: true, get: () => Queue, set: value => { Queue = value; } },
        Deque: { enumerable: true, get: () => Deque, set: value => { Deque = value; } },
        NodeHandle: { enumerable: true, get: () => NodeHandle, set: value => { NodeHandle = value; } },
        NodeArray: { enumerable: true, get: () => NodeArray, set: value => { NodeArray = value; } },
        EnumEntry: { enumerable: true, get: () => EnumEntry, set: value => { EnumEntry = value; } },
        Enum: { enumerable: true, get: () => Enum, set: value => { Enum = value; } },
        TaskScheduler: { enumerable: true, get: () => TaskScheduler, set: value => { TaskScheduler = value; } },
        Clock: { enumerable: true, get: () => Clock, set: value => { Clock = value; } },
        FixedRateController: { enumerable: true, get: () => FixedRateController, set: value => { FixedRateController = value; } },
        DrawingController: { enumerable: true, get: () => DrawingController, set: value => { DrawingController = value; } },
        FrameLoop: { enumerable: true, get: () => FrameLoop, set: value => { FrameLoop = value; } },
        Keybindings: { enumerable: true, get: () => Keybindings, set: value => { Keybindings = value; } },
        DynamicRectangle: { enumerable: true, get: () => DynamicRectangle, set: value => { DynamicRectangle = value; } },
        Device: { enumerable: true, get: () => Device, set: value => { Device = value; } },
        RenderScheduler: { enumerable: true, get: () => RenderScheduler, set: value => { RenderScheduler = value; } },

        BigNumber: { enumerable: true, get: () => BigNumber, set: value => { BigNumber = value; } },
        FractionBase: { enumerable: true, get: () => FractionBase, set: value => { FractionBase = value; } },
        Fraction: { enumerable: true, get: () => Fraction, set: value => { Fraction = value; } },
        BigFraction: { enumerable: true, get: () => BigFraction, set: value => { BigFraction = value; } },
        Color: { enumerable: true, get: () => Color, set: value => { Color = value; } },
        Point: { enumerable: true, get: () => Point, set: value => { Point = value; } },
        EquationError: { enumerable: true, get: () => EquationError, set: value => { EquationError = value; } },
        Equation: { enumerable: true, get: () => Equation, set: value => { Equation = value; } },
        NumberEquation: { enumerable: true, get: () => NumberEquation, set: value => { NumberEquation = value; } },
        BigNumberEquation: { enumerable: true, get: () => BigNumberEquation, set: value => { BigNumberEquation = value; } },
        BooleanEquation: { enumerable: true, get: () => BooleanEquation, set: value => { BooleanEquation = value; } },
        VariableBase: {
            enumerable: true,
            get: () => VariableBase,
            set: (newClass) => {
                VariableBase = newClass;
            }
        },
        Variable: {
            enumerable: true,
            get: () => Variable,
            set: (newClass) => {
                Variable = newClass;
            }
        },
        DependentVariable: {
            enumerable: true,
            get: () => DependentVariable,
            set: (newClass) => {
                DependentVariable = newClass;
            }
        },
        ManualVariable: {
            enumerable: true,
            get: () => ManualVariable,
            set: (newClass) => {
                ManualVariable = newClass;
            }
        }
    });

    Object.defineProperty(ReactionForge, `VariableType`, { enumerable: true, value: VariableType });
    ReactionForge.Actions = Actions;
    ReactionForge.UI = UI;
    ReactionForge.Sorting = Sorting;
    ReactionForge.MathUtil = MathUtil;
    ReactionForge.StringHelper = StringHelper;
    ReactionForge.ObjectUtil = ObjectUtil;
    Object.defineProperty(ReactionForge, `SimpleEnum`, { enumerable: true, get: () => Enum, set: value => { Enum = value; } });

    ReactionForge.pauseNotifications = pauseNotifications;
    ReactionForge.batch = batch;
    ReactionForge.transaction = transaction;
    ReactionForge.changeState = changeState;
    ReactionForge.onMutation = onMutation;
    ReactionForge.scheduleConsequence = scheduleConsequence;
    ReactionForge.flushConsequences = flushConsequences;
    ReactionForge.withoutConsequences = withoutConsequences;

    //Stable extension boundary for higher-level libraries. Keep the reactive graph,
    //journal, resource accounting and snapshot internals owned by this library.
    Object.defineProperty(ReactionForge, "Extensions", { enumerable: true, value: Object.freeze({
        apiVersion: 1,
        registerDefinitionType,
        isCalculating: () => currentCalculation !== null,
        inTransaction: () => currentStateTransaction !== null,
        consequencesSuppressed,
        assertOperationMutation,
        assertOutsideStateTransaction,
        readOperationCalculation,
        requireOperationFunction,
        operationResult,
        runOperationCallbacks,
        operationZeroTime,
        operationTime,
        subtractOperationTime,
        minOperationTime,
        requireOperationLimit,
        requireContextSnapshotAdapter,
        captureContextSnapshot,
        restoreContextSnapshot,
        requireSnapshotFields,
        registerSnapshotOption,
        snapshotCollectionArray,
        requireLevelInteger,
        requireProgress,
        resourceAmount,
        commitResourcePlans,
        requireRequirements,
        failedRequirements,
        requireEffects,
        executeEffects,
        needsStateJournal,
        recordStateChange,
        markStateMutation,
        publishStateMutation,
        throwActionErrors
    }) });

    globalThis.ReactionForge = ReactionForge;

    Object.defineProperties(ReactionForge, {
        GlobalVariableRegistry: { enumerable: true, get: () => GlobalVariableRegistry, set: value => { GlobalVariableRegistry = value; } },
        Globals: { enumerable: true, value: Globals },
        ExpressionError: { enumerable: true, get: () => ExpressionError, set: value => { ExpressionError = value; } },
        CompiledExpression: { enumerable: true, get: () => CompiledExpression, set: value => { CompiledExpression = value; } },
        FractionEquation: { enumerable: true, get: () => FractionEquation, set: value => { FractionEquation = value; } },
        Expressions: { enumerable: true, value: Expressions },
        compileExpression: { enumerable: true, value: compileExpression }
    });

    Object.defineProperty(ReactionForge, "version", { enumerable: true, value: "0.4.0" });
})();