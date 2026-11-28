import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateFoir, calculateLoan, calculateLtv } from './loanCalculator';

test('Reducing balance EMI and full amortization converge to zero closing balance', () => {
  const result = calculateLoan({
    principal: 1000000,
    annualInterestRate: 10,
    tenureMonths: 120,
    method: 'Reducing Balance',
    processingFeePercent: 1,
    otherUpfrontCharges: 5000,
    thirdPartyCharges: 2000,
    propertyValue: 1600000,
    monthlyIncome: 80000,
    existingObligations: 10000,
    startDate: '2026-01-01',
  });

  // Standard EMI for 10,00,000 @ 10% for 120 months is ~13,215.07
  assert.ok(Math.abs(result.emi - 13215.07) < 0.05, `Expected EMI ~13215.07, got ${result.emi}`);
  assert.equal(result.schedule.length, 120);
  assert.equal(result.schedule[result.schedule.length - 1].closingBalance, 0);
  assert.equal(result.processingFee, 10000);
  assert.equal(result.netDisbursement, 983000);
  // APR must exceed nominal 10% because upfront fees reduce net disbursement
  assert.ok(result.apr > 10.2 && result.apr < 10.6, `Expected APR ~10.39%, got ${result.apr}%`);
  assert.equal(result.ltvRatio, 62.5);
  assert.ok(result.foirRatio !== null && result.foirRatio > 28 && result.foirRatio < 30);
});

test('Flat interest rate calculates exact simple interest and higher effective APR', () => {
  const result = calculateLoan({
    principal: 500000,
    annualInterestRate: 10,
    tenureMonths: 60,
    method: 'Flat Rate',
    processingFeePercent: 1,
    startDate: '2026-01-01',
  });

  // 500,000 * 10% * 5 years = 250,000 total interest; total repayment = 750,000; EMI = 12,500
  assert.equal(result.totalInterest, 250000);
  assert.equal(result.totalRepayment, 750000);
  assert.equal(result.emi, 12500);
  assert.equal(result.schedule[result.schedule.length - 1].closingBalance, 0);
  // 10% flat for 5 years has ~17.3%-18% effective APR
  assert.ok(result.apr > 17 && result.apr < 18.5, `Expected flat-rate APR > 17%, got ${result.apr}%`);
});

test('Zero interest rate loan computes principal / tenure accurately', () => {
  const result = calculateLoan({
    principal: 120000,
    annualInterestRate: 0,
    tenureMonths: 12,
    method: 'Reducing Balance',
  });
  assert.equal(result.emi, 10000);
  assert.equal(result.totalInterest, 0);
  assert.equal(result.totalRepayment, 120000);
  assert.equal(result.apr, 0);
});

test('Input validation rejects invalid principal, interest rate, or tenure', () => {
  assert.throws(() =>
    calculateLoan({ principal: 0, annualInterestRate: 9, tenureMonths: 12, method: 'Reducing Balance' }),
  );
  assert.throws(() =>
    calculateLoan({ principal: 100000, annualInterestRate: -2, tenureMonths: 12, method: 'Reducing Balance' }),
  );
  assert.throws(() =>
    calculateLoan({ principal: 100000, annualInterestRate: 9, tenureMonths: 0, method: 'Reducing Balance' }),
  );
});

test('LTV and FOIR helpers return null when denominator is zero', () => {
  assert.equal(calculateLtv(500000, 0), null);
  assert.equal(calculateFoir(10000, 2000, 0), null);
});
