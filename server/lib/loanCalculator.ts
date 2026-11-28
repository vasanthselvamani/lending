import type {
  LoanCalculationInput,
  LoanCalculationResult,
} from '../../src/types/lending';

function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function addMonthsIso(startDateIso: string, monthsToAdd: number): string {
  const base = startDateIso ? new Date(`${startDateIso}T00:00:00Z`) : new Date();
  if (Number.isNaN(base.getTime())) {
    const fallback = new Date();
    fallback.setUTCMonth(fallback.getUTCMonth() + monthsToAdd);
    return fallback.toISOString().slice(0, 10);
  }
  const day = base.getUTCDate();
  const target = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() + monthsToAdd, 1));
  const maxDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(day, maxDay));
  return target.toISOString().slice(0, 10);
}

/**
 * Computes Annual Percentage Rate (APR) using Newton-Raphson IRR
 * solving: sum(payment_k / (1 + r)^k) = netDisbursement
 * Returns nominal annualized percentage rate (monthly IRR * 12 * 100),
 * matching RBI Key Fact Statement (KFS) APR methodology.
 */
export function computeAprPercent(
  netDisbursement: number,
  installments: number[],
  fallbackNominalRate: number,
): number {
  if (netDisbursement <= 0 || installments.length === 0) {
    return round2(fallbackNominalRate);
  }

  const totalPayments = installments.reduce((sum, p) => sum + p, 0);
  if (totalPayments <= netDisbursement) {
    return 0;
  }

  // Initial monthly rate guess
  let r = Math.max(0.0005, fallbackNominalRate / 1200);

  for (let iter = 0; iter < 100; iter += 1) {
    let npv = -netDisbursement;
    let dNpv = 0;

    for (let k = 0; k < installments.length; k += 1) {
      const t = k + 1;
      const denom = Math.pow(1 + r, t);
      npv += installments[k] / denom;
      dNpv -= (t * installments[k]) / (denom * (1 + r));
    }

    if (Math.abs(npv) < 1e-6) {
      break;
    }
    if (Math.abs(dNpv) < 1e-12) {
      break;
    }

    const nextR = r - npv / dNpv;
    if (!Number.isFinite(nextR) || nextR <= -0.99) {
      r = r / 2;
    } else if (Math.abs(nextR - r) < 1e-10) {
      r = nextR;
      break;
    } else {
      r = nextR;
    }
  }

  if (!Number.isFinite(r) || r < 0) {
    return round2(fallbackNominalRate);
  }

  return round2(r * 12 * 100);
}

export function calculateLtv(loanAmount: number, propertyValue: number): number | null {
  if (!Number.isFinite(loanAmount) || !Number.isFinite(propertyValue) || propertyValue <= 0) {
    return null;
  }
  return round2((loanAmount / propertyValue) * 100);
}

export function calculateFoir(
  emi: number,
  existingObligations: number,
  monthlyIncome: number,
): number | null {
  if (!Number.isFinite(monthlyIncome) || monthlyIncome <= 0) {
    return null;
  }
  const safeExisting = Number.isFinite(existingObligations) && existingObligations > 0 ? existingObligations : 0;
  return round2(((emi + safeExisting) / monthlyIncome) * 100);
}

export function calculateLoan(input: LoanCalculationInput): LoanCalculationResult {
  const {
    principal,
    annualInterestRate,
    tenureMonths,
    method,
    processingFeePercent = 0,
    processingFeeFixed,
    otherUpfrontCharges = 0,
    thirdPartyCharges = 0,
    propertyValue = 0,
    monthlyIncome = 0,
    existingObligations = 0,
    startDate,
  } = input;

  if (!Number.isFinite(principal) || principal <= 0) {
    throw new Error('Loan principal must be greater than zero.');
  }
  if (!Number.isFinite(annualInterestRate) || annualInterestRate < 0 || annualInterestRate > 60) {
    throw new Error('Annual interest rate must be between 0% and 60%.');
  }
  if (!Number.isInteger(tenureMonths) || tenureMonths < 1 || tenureMonths > 480) {
    throw new Error('Loan tenure must be a whole number between 1 and 480 months.');
  }
  if (method !== 'Reducing Balance' && method !== 'Flat Rate') {
    throw new Error('Unsupported loan calculation method.');
  }
  if (processingFeePercent < 0 || processingFeePercent > 25) {
    throw new Error('Processing fee percentage must be between 0% and 25%.');
  }
  if (otherUpfrontCharges < 0 || thirdPartyCharges < 0) {
    throw new Error('Upfront charges cannot be negative.');
  }

  const baseStartDate = startDate || new Date().toISOString().slice(0, 10);
  const processingFee =
    processingFeeFixed !== undefined && Number.isFinite(processingFeeFixed) && processingFeeFixed >= 0
      ? round2(processingFeeFixed)
      : round2((principal * processingFeePercent) / 100);

  const safeOther = round2(otherUpfrontCharges);
  const safeThirdParty = round2(thirdPartyCharges);
  const totalUpfrontDeductions = round2(processingFee + safeOther + safeThirdParty);
  const netDisbursement = round2(Math.max(0, principal - totalUpfrontDeductions));

  const schedule: LoanCalculationResult['schedule'] = [];
  let emi = 0;
  let totalInterest = 0;
  let totalRepayment = 0;

  if (method === 'Reducing Balance') {
    const monthlyRate = annualInterestRate / 1200;
    if (monthlyRate === 0) {
      emi = round2(principal / tenureMonths);
    } else {
      const factor = Math.pow(1 + monthlyRate, tenureMonths);
      emi = round2((principal * monthlyRate * factor) / (factor - 1));
    }

    let openingBalance = round2(principal);
    for (let i = 1; i <= tenureMonths; i += 1) {
      const interestComponent = round2(openingBalance * monthlyRate);
      let principalComponent = round2(emi - interestComponent);
      let installmentEmi = emi;

      if (i === tenureMonths || principalComponent >= openingBalance) {
        principalComponent = round2(openingBalance);
        installmentEmi = round2(principalComponent + interestComponent);
      }

      const closingBalance = round2(Math.max(0, openingBalance - principalComponent));
      schedule.push({
        installmentNumber: i,
        dueDate: addMonthsIso(baseStartDate, i),
        openingBalance,
        emiAmount: installmentEmi,
        principalComponent,
        interestComponent,
        closingBalance,
      });

      totalInterest = round2(totalInterest + interestComponent);
      totalRepayment = round2(totalRepayment + installmentEmi);
      openingBalance = closingBalance;
    }
  } else {
    // Flat Interest Rate: Total Interest = P * (R/100) * (n/12)
    const years = tenureMonths / 12;
    const totalFlatInterest = round2(principal * (annualInterestRate / 100) * years);
    const totalFlatRepayment = round2(principal + totalFlatInterest);
    emi = round2(totalFlatRepayment / tenureMonths);

    const monthlyPrincipalBase = round2(principal / tenureMonths);
    const monthlyInterestBase = round2(totalFlatInterest / tenureMonths);

    let openingBalance = round2(principal);
    let remainingInterest = totalFlatInterest;

    for (let i = 1; i <= tenureMonths; i += 1) {
      const isLast = i === tenureMonths;
      const principalComponent = isLast ? round2(openingBalance) : monthlyPrincipalBase;
      const interestComponent = isLast ? round2(Math.max(0, remainingInterest)) : monthlyInterestBase;
      const installmentEmi = round2(principalComponent + interestComponent);
      const closingBalance = round2(Math.max(0, openingBalance - principalComponent));

      schedule.push({
        installmentNumber: i,
        dueDate: addMonthsIso(baseStartDate, i),
        openingBalance,
        emiAmount: installmentEmi,
        principalComponent,
        interestComponent,
        closingBalance,
      });

      totalInterest = round2(totalInterest + interestComponent);
      totalRepayment = round2(totalRepayment + installmentEmi);
      openingBalance = closingBalance;
      remainingInterest = round2(remainingInterest - interestComponent);
    }
  }

  const apr = computeAprPercent(
    netDisbursement,
    schedule.map((row) => row.emiAmount),
    annualInterestRate,
  );

  return {
    principal: round2(principal),
    annualInterestRate: round2(annualInterestRate),
    tenureMonths,
    method,
    emi,
    totalInterest,
    totalRepayment,
    processingFee,
    otherUpfrontCharges: safeOther,
    thirdPartyCharges: safeThirdParty,
    totalUpfrontDeductions,
    netDisbursement,
    apr,
    ltvRatio: calculateLtv(principal, propertyValue),
    foirRatio: calculateFoir(emi, existingObligations, monthlyIncome),
    schedule,
  };
}
