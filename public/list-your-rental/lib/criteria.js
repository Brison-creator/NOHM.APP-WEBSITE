// "My own requirements": a short form over the server's structured
// criteria. It starts from the landlord's own, or NOHM Recommended, and
// changes only what the form asks; the rest (the fair housing rules the
// server fixes among them) goes back as it came. The server checks it all.

const CHOICES = {
  income: [['', 'No minimum'], ['2', '2 times the rent'], ['2.5', '2.5 times the rent'], ['3', '3 times the rent'], ['3.5', '3.5 times the rent']],
  months: [['0', 'None needed'], ['6', '6 months'], ['12', '12 months'], ['24', '24 months']],
  years: [['', 'Not considered'], ['1', 'Last year'], ['2', 'Last 2 years'], ['3', 'Last 3 years'], ['5', 'Last 5 years'], ['7', 'Last 7 years']],
  people: [['2', '2 per bedroom'], ['2.5', '2.5 per bedroom'], ['3', '3 per bedroom'], ['4', '4 per bedroom']],
};

/** A select's choices with the value it already has among them. */
export function choicesWith(name, value) {
  const v = value == null ? '' : String(value);
  const list = CHOICES[name];
  return list.some(([k]) => k === v) ? list : [...list, [v, v]];
}

/** The form's first values from requirements. */
export function formOf(r) {
  return {
    income: r.income.minIncomeToRent ?? '',
    guarantor: r.income.guarantorAccepted,
    credit: r.credit.minCreditScore ?? '',
    months: r.rentalHistory.minMonthsHistory,
    evictions: r.rentalHistory.evictionJudgmentLookbackYears ?? '',
    reference: r.rentalHistory.landlordReferenceRequested,
    people: r.occupancy.maxPersonsPerBedroom,
    convictions: r.background.considersCriminalHistory ? r.background.convictionCategories : [],
    convictionYears: r.background.lookbackYears ?? 5,
    other: (r.other || []).join('\n'),
  };
}

/** The form back as requirements: { ok, requirements } or { ok: false, error, field }. */
export function requirementsFrom(base, f) {
  const score = String(f.credit ?? '').trim();
  if (score && !(/^\d{3}$/.test(score) && +score >= 300 && +score <= 850)) return { ok: false, field: 'credit', error: 'A score from 300 to 850, or leave it empty.' };
  const num = (v) => (v === '' || v == null ? null : Number(v));
  const considers = f.convictions.length > 0;
  return {
    ok: true,
    requirements: {
      ...base,
      income: { ...base.income, minIncomeToRent: num(f.income), guarantorAccepted: Boolean(f.guarantor) },
      credit: { ...base.credit, minCreditScore: num(score) },
      rentalHistory: { ...base.rentalHistory, minMonthsHistory: Number(f.months), evictionJudgmentLookbackYears: num(f.evictions), landlordReferenceRequested: Boolean(f.reference) },
      occupancy: { ...base.occupancy, maxPersonsPerBedroom: Number(f.people) },
      background: { ...base.background, considersCriminalHistory: considers, convictionCategories: [...f.convictions], lookbackYears: considers ? Number(f.convictionYears) : null },
      other: String(f.other || '').split('\n').map((s) => s.trim()).filter(Boolean),
    },
  };
}
