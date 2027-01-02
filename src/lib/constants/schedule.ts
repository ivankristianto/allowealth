export const INSTRUMENT_GROUPS = ['government_bond', 'corporate_bond', 'time_deposit'] as const;
export type InstrumentGroup = (typeof INSTRUMENT_GROUPS)[number];

export const SCHEDULE_FREQUENCIES = [
  'monthly',
  'quarterly',
  'semiannual',
  'annual',
  'at_maturity',
  'manual',
] as const;
export type ScheduleFrequency = (typeof SCHEDULE_FREQUENCIES)[number];

export const INSTRUMENT_GROUP_LABELS: Record<InstrumentGroup, string> = {
  government_bond: 'Government bonds',
  corporate_bond: 'Corporate bonds',
  time_deposit: 'Time deposits',
};

export const INSTRUMENT_LABELS: Record<InstrumentGroup, string> = {
  government_bond: 'Government bond',
  corporate_bond: 'Corporate bond',
  time_deposit: 'Time deposit',
};

export const SCHEDULE_FREQUENCY_LABELS: Record<ScheduleFrequency, string> = {
  monthly: 'Every month',
  quarterly: 'Every 3 months',
  semiannual: 'Every 6 months',
  annual: 'Once a year',
  at_maturity: 'At maturity',
  manual: 'Typed by hand',
};
