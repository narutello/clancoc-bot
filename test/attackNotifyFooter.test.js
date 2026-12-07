const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  attackOutcomeFooter,
  formatAttackDest,
} = require('../utils/attackOutcome');

describe('attackOutcomeFooter', () => {
  it('3-star perfect clear', () => {
    const line = attackOutcomeFooter(3, 100, 'fa');
    assert.match(line, /نابودی کامل|بی‌نقص/);
  });

  it('2-star bands by destruction', () => {
    assert.match(attackOutcomeFooter(2, 95, 'fa'), /سه ستاره/);
    assert.match(attackOutcomeFooter(2, 80, 'fa'), /خوبی/);
    assert.match(attackOutcomeFooter(2, 40, 'fa'), /بهتری/);
  });

  it('1-star bands by destruction', () => {
    assert.match(attackOutcomeFooter(1, 60, 'fa'), /یک ستاره/);
    assert.match(attackOutcomeFooter(1, 20, 'fa'), /جبران/);
  });

  it('zero stars', () => {
    assert.match(attackOutcomeFooter(0, 0, 'fa'), /انتظار/);
  });
});

describe('formatAttackDest', () => {
  it('rounds whole percents', () => {
    assert.equal(formatAttackDest(100), '100');
    assert.equal(formatAttackDest(99.0), '99');
  });

  it('keeps fractional when needed', () => {
    assert.equal(formatAttackDest(87.5), '87.5');
  });
});
