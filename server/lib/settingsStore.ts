import fs from 'fs';
import path from 'path';
import type { OfficeSettings } from '../../src/types/lending';

export const DEFAULT_SETTINGS: OfficeSettings = {
  institutionName: 'Meridian Housing & Property Finance',
  institutionSubtitle: 'Internal Lending Operations Desk',
  registrationNumber: 'CIN: U65922MH2018PLC304912 · Internal Credit Office',
  branchName: 'Head Office — Mumbai',
  branchCode: 'MH-001',
  branchAddress: '4th Floor, Trade Centre, Bandra Kurla Complex, Mumbai, Maharashtra 400051',
  branchPhone: '+91 22 4092 7800',
  branchEmail: 'credit.desk@meridianlending.local',
  authorizedSignatoryName: 'Rajeshwar Kulkarni',
  authorizedSignatoryTitle: 'Head of Credit & Operations',
  grievanceOfficerName: 'Meenakshi Sundaram',
  grievanceOfficerContact: '+91 22 4092 7899 (Mon–Fri, 10:00 AM – 6:00 PM)',
  grievanceEscalationEmail: 'grievance.officer@meridianlending.local',
  defaultCalculationMethod: 'Reducing Balance',
  allowFlatRateCalculation: true,
  defaultProcessingFeePercent: 1.0,
  defaultSanctionValidityDays: 30,
  defaultPenalChargesPolicy:
    'Penal charges, if applicable on delayed EMI payment, shall be levied as per the lender’s approved Schedule of Charges and shall not be capitalized.',
  defaultPrepaymentTerms:
    'Floating-rate individual Home Loans carry zero prepayment/foreclosure charges as per applicable regulatory guidelines. Fixed-rate and business LAP facilities follow the lender’s approved Schedule of Charges.',
  defaultSanctionConditions: [
    '1. This sanction is subject to satisfactory completion of legal title search and technical property valuation.',
    '2. Execution of loan agreement, demand promissory note, and creation of equitable mortgage prior to disbursement.',
    '3. Submission of post-dated ECS/NACH mandate from the primary salary or business operating bank account.',
    '4. Any material adverse change in income, employment, credit bureau report, or property title prior to disbursement may require credit re-appraisal.',
    '5. This internal office document becomes binding only upon formal approval and execution by the authorized signatory.',
  ].join('\n'),
  defaultBorrowerDisclosures: [
    '• All interest rates, fees, and charges listed in this Key Fact Statement (KFS) reflect the approved terms configured for this loan application.',
    '• For floating interest rate facilities, future benchmark resets may change the EMI amount or residual loan tenure.',
    '• No hidden charges beyond those explicitly disclosed in this KFS shall be collected from the borrower.',
    '• Cooling-off / look-up period and grievance redressal rights apply strictly in accordance with the lender’s approved regulatory policy.',
  ].join('\n'),
  sessionTimeoutMinutes: 30,
  currencySymbol: '₹',
};

export class SettingsStore {
  private readonly filePath: string;

  constructor(dataDir: string) {
    this.filePath = path.resolve(dataDir, 'settings.json');
    this.ensureExists();
  }

  private ensureExists(): void {
    const dir = path.dirname(this.filePath);
    fs.mkdirSync(dir, { recursive: true });
    if (!fs.existsSync(this.filePath)) {
      fs.writeFileSync(this.filePath, JSON.stringify(DEFAULT_SETTINGS, null, 2), { encoding: 'utf8' });
    }
  }

  public get(): OfficeSettings {
    this.ensureExists();
    try {
      const parsed = JSON.parse(fs.readFileSync(this.filePath, 'utf8')) as Partial<OfficeSettings>;
      return { ...DEFAULT_SETTINGS, ...parsed };
    } catch {
      return { ...DEFAULT_SETTINGS };
    }
  }

  public update(patch: Partial<OfficeSettings>): OfficeSettings {
    const current = this.get();
    const next: OfficeSettings = {
      ...current,
      ...patch,
      defaultProcessingFeePercent: Number.isFinite(Number(patch.defaultProcessingFeePercent))
        ? Math.max(0, Math.min(25, Number(patch.defaultProcessingFeePercent)))
        : current.defaultProcessingFeePercent,
      defaultSanctionValidityDays: Number.isFinite(Number(patch.defaultSanctionValidityDays))
        ? Math.max(1, Math.min(180, Math.round(Number(patch.defaultSanctionValidityDays))))
        : current.defaultSanctionValidityDays,
      sessionTimeoutMinutes: Number.isFinite(Number(patch.sessionTimeoutMinutes))
        ? Math.max(5, Math.min(240, Math.round(Number(patch.sessionTimeoutMinutes))))
        : current.sessionTimeoutMinutes,
    };
    const tmp = `${this.filePath}.${Date.now()}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(next, null, 2), { encoding: 'utf8' });
    fs.renameSync(tmp, this.filePath);
    return next;
  }
}
