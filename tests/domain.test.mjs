import test from 'node:test';
import assert from 'node:assert/strict';
import { nightsBetween, calculateCost, compareOffers, validateApproval, normalizeExtractionField } from '../src/domain.js';

const requirements = { check_in:'2027-04-12', check_out:'2027-04-17', rooms:2, guests:4, currency:'EUR', breakfast:'required' };

test('nightsBetween returns exact number of nights and rejects invalid intervals', () => {
  assert.equal(nightsBetween('2027-04-12','2027-04-17'), 5);
  assert.equal(nightsBetween('2027-04-17','2027-04-12'), null);
  assert.equal(nightsBetween('bad','2027-04-12'), null);
});

test('cost engine multiplies a per-night room rate by nights and rooms', () => {
  const result = calculateCost({ quoted_amount:100, amount_type:'PER_NIGHT', currency:'EUR', fees:[], terms:{deposit_amount:300} }, requirements);
  assert.equal(result.baseAmount,1000);
  assert.equal(result.knownSubtotal,1000);
  assert.equal(result.deposit,300);
  assert.equal(result.depositIsCost,false);
  assert.equal(result.complete,true);
});

test('known subtotal is never promoted to a complete total even without listed fees', () => {
  const result = calculateCost({ quoted_amount:480, amount_type:'KNOWN_SUBTOTAL', currency:'EUR', fees:[], terms:{} }, requirements);
  assert.equal(result.knownSubtotal,480);
  assert.equal(result.complete,false);
});

test('known per-stay excluded fee is added only when currency and basis are explicit', () => {
  const result = calculateCost({ quoted_amount:450, amount_type:'TOTAL', currency:'EUR', fees:[{name:'City tax',amount:20,currency:'EUR',charge_basis:'PER_STAY',pricing_status:'EXCLUDED',review_status:'CONFIRMED',mandatory:true}], terms:{} }, requirements);
  assert.equal(result.knownSubtotal,470);
  assert.equal(result.complete,true);
  assert.deepEqual(result.excludedMandatoryFees,['City tax']);
});

test('fee with unclear basis remains unresolved rather than being added as a flat amount', () => {
  const result = calculateCost({ quoted_amount:450, amount_type:'TOTAL', currency:'EUR', fees:[{name:'City tax',amount:20,currency:'EUR',charge_basis:'UNKNOWN',pricing_status:'EXCLUDED',review_status:'CONFIRMED',mandatory:true}], terms:{} }, requirements);
  assert.equal(result.knownSubtotal,450);
  assert.equal(result.complete,false);
  assert.deepEqual(result.unknownMandatoryFees,['City tax']);
});

test('AI fee candidates are not counted until a human confirms them', () => {
  const result = calculateCost({ quoted_amount:450, amount_type:'TOTAL', currency:'EUR', fees:[{name:'City tax',amount:10,currency:'EUR',charge_basis:'PER_PERSON_PER_NIGHT',pricing_status:'EXCLUDED',review_status:'PENDING',mandatory:true}], terms:{} }, requirements);
  assert.equal(result.knownSubtotal,450);
  assert.equal(result.complete,false);
  assert.deepEqual(result.unknownMandatoryFees,['City tax']);
});

test('per-person-per-night fee multiplies by nights and guests after evidence review', () => {
  const result = calculateCost({ quoted_amount:450, amount_type:'TOTAL', currency:'EUR', fees:[{name:'City tax',amount:10,currency:'EUR',charge_basis:'PER_PERSON_PER_NIGHT',pricing_status:'EXCLUDED',review_status:'CONFIRMED',mandatory:true}], terms:{} }, requirements);
  assert.equal(result.knownMandatoryFees,200);
  assert.equal(result.knownSubtotal,650);
  assert.equal(result.complete,true);
});

test('unknown mandatory fees do not become zero and block complete cost', () => {
  const result = calculateCost({ quoted_amount:480, amount_type:'KNOWN_SUBTOTAL', currency:'EUR', fees:[{name:'City tax',status:'UNKNOWN',mandatory:true,amount:null}], terms:{} }, requirements);
  assert.equal(result.knownSubtotal,480);
  assert.equal(result.complete,false);
  assert.deepEqual(result.unknownMandatoryFees,['City tax']);
});

test('unknown optional fees are disclosed but do not block cost completeness', () => {
  const result = calculateCost({ quoted_amount:480, amount_type:'TOTAL', currency:'EUR', fees:[{name:'Parking',status:'UNKNOWN',mandatory:false,amount:null}], terms:{} }, requirements);
  assert.equal(result.complete,true);
  assert.deepEqual(result.unknownOptionalFees,['Parking']);
});

test('unresolved or unsupported amount basis is incomplete', () => {
  const result = calculateCost({ quoted_amount:100, amount_type:'UNKNOWN', currency:'EUR', fees:[], terms:{} }, requirements);
  assert.equal(result.knownSubtotal,null);
  assert.equal(result.complete,false);
});

test('comparison blocks offers whose room count differs from the case requirement', () => {
  const offers = [
    { supplier:'Hotel A', currency:'EUR', conditions:{check_in:requirements.check_in,check_out:requirements.check_out,rooms:2,guests:4}, terms:{} },
    { supplier:'Hotel B', currency:'EUR', conditions:{check_in:requirements.check_in,check_out:requirements.check_out,rooms:1,guests:4}, terms:{} }
  ];
  const result = compareOffers(requirements, offers);
  assert.equal(result.result,'NOT_COMPARABLE');
  assert.equal(result.differences[0].field,'rooms');
});

test('comparison flags material differences while preserving comparable base requirements', () => {
  const offers = [
    { supplier:'Hotel A', currency:'EUR', conditions:{check_in:requirements.check_in,check_out:requirements.check_out,rooms:2,guests:4}, terms:{breakfast_status:'INCLUDED',tax_status:'INCLUDED',cancellation_policy:'Free cancellation'} },
    { supplier:'Hotel B', currency:'EUR', conditions:{check_in:requirements.check_in,check_out:requirements.check_out,rooms:2,guests:4}, terms:{breakfast_status:'EXCLUDED',tax_status:'UNKNOWN',cancellation_policy:'Non-refundable'} }
  ];
  const result = compareOffers({ ...requirements, breakfast:'preferred' }, offers);
  assert.equal(result.result,'COMPARABLE_WITH_DIFFERENCES');
  assert.equal(result.differences.length,3);
});

test('comparison refuses to compare currencies that have not been verified', () => {
  const offers = [
    { supplier:'Hotel A', currency:null, conditions:{check_in:requirements.check_in,check_out:requirements.check_out,rooms:2,guests:4}, terms:{breakfast_status:'INCLUDED',tax_status:'INCLUDED',cancellation_policy:'Free cancellation'} },
    { supplier:'Hotel B', currency:'EUR', conditions:{check_in:requirements.check_in,check_out:requirements.check_out,rooms:2,guests:4}, terms:{breakfast_status:'INCLUDED',tax_status:'INCLUDED',cancellation_policy:'Free cancellation'} }
  ];
  assert.equal(compareOffers(requirements, offers).result,'INSUFFICIENT_DATA');
});

test('comparison flags missing material terms instead of treating two missing values as equal', () => {
  const offers = [
    { supplier:'Hotel A', currency:'EUR', conditions:{check_in:requirements.check_in,check_out:requirements.check_out,rooms:2,guests:4}, terms:{breakfast_status:'INCLUDED',tax_status:null,cancellation_policy:null} },
    { supplier:'Hotel B', currency:'EUR', conditions:{check_in:requirements.check_in,check_out:requirements.check_out,rooms:2,guests:4}, terms:{breakfast_status:'INCLUDED',tax_status:null,cancellation_policy:null} }
  ];
  const result = compareOffers(requirements, offers);
  assert.equal(result.result,'COMPARABLE_WITH_DIFFERENCES');
  assert.ok(result.differences.some(d => d.field === 'tax_status' && d.severity === 'MISSING_DATA'));
});

test('required breakfast missing is insufficient and required breakfast excluded is not comparable', () => {
  const base = { supplier:'Hotel A', currency:'EUR', conditions:{check_in:requirements.check_in,check_out:requirements.check_out,rooms:2,guests:4}, terms:{tax_status:'INCLUDED',cancellation_policy:'Free cancellation'} };
  const other = { ...base, supplier:'Hotel B', terms:{...base.terms,breakfast_status:'INCLUDED'} };
  assert.equal(compareOffers(requirements, [base, other]).result,'INSUFFICIENT_DATA');
  assert.equal(compareOffers(requirements, [{...base,terms:{...base.terms,breakfast_status:'EXCLUDED'}}, other]).result,'NOT_COMPARABLE');
});

test('comparison with fewer than two offers is insufficient', () => {
  assert.equal(compareOffers(requirements, []).result,'INSUFFICIENT_DATA');
});

test('AI fields remain UNKNOWN unless both value and evidence are present', () => {
  assert.equal(normalizeExtractionField({key:'tax',value:10,evidence_location:'p.1',evidence_quote:'City tax EUR 10'}).status,'PENDING');
  assert.equal(normalizeExtractionField({key:'tax',value:10,evidence_location:null,evidence_quote:null}).status,'UNKNOWN');
  assert.equal(normalizeExtractionField({key:'tax',value:null,evidence_location:'p.1',evidence_quote:'Not stated'}).status,'UNKNOWN');
});

test('clean approval requires current comparison, resolved key fields and complete cost', () => {
  const comparison = {case_revision:3,result:'SAME_REQUIREMENT'};
  const base = {comparison,caseRevision:3,criticalFields:[{status:'CONFIRMED'}],costs:[{complete:true}]};
  assert.deepEqual(validateApproval({status:'APPROVED',...base}),{ok:true});
  assert.equal(validateApproval({status:'APPROVED',...base,criticalFields:[{status:'UNKNOWN'}]}).error,'CRITICAL_FIELDS_UNRESOLVED');
  assert.equal(validateApproval({status:'APPROVED',...base,costs:[{complete:false}]}).error,'COSTS_INCOMPLETE');
  assert.equal(validateApproval({status:'APPROVED',...base,comparison:{...comparison,case_revision:2}}).error,'COMPARISON_STALE');
});

test('exception approval requires a meaningful note but cannot bypass incomparable quotes', () => {
  const base = {comparison:{case_revision:2,result:'COMPARABLE_WITH_DIFFERENCES'},caseRevision:2,criticalFields:[{key:'tax_status',status:'UNKNOWN'}],costs:[{complete:false}]};
  assert.deepEqual(validateApproval({status:'APPROVED_WITH_EXCEPTIONS',...base,note:'City tax unknown; client accepts this risk.'}),{ok:true});
  assert.equal(validateApproval({status:'APPROVED_WITH_EXCEPTIONS',...base,criticalFields:[{key:'quoted_amount',status:'PENDING'}],note:'City tax unknown; client accepts this risk.'}).error,'CORE_FIELDS_UNRESOLVED');
  assert.equal(validateApproval({status:'APPROVED_WITH_EXCEPTIONS',...base,note:'ok'}).error,'EXCEPTION_NOTE_REQUIRED');
  assert.equal(validateApproval({status:'APPROVED_WITH_EXCEPTIONS',...base,comparison:{...base.comparison,result:'NOT_COMPARABLE'},note:'A sufficiently long exception note'}).error,'OFFERS_NOT_COMPARABLE');
});


test('AI-drafted price and currency are excluded from monetary totals until human confirmation', () => {
  const result = calculateCost({
    quoted_amount: 500, amount_type: 'TOTAL', currency: 'EUR',
    fields: [
      { key: 'quoted_amount', status: 'PENDING' },
      { key: 'currency', status: 'PENDING' },
      { key: 'tax_status', status: 'CONFIRMED' }
    ], fees: [{ name: 'City tax', amount: 5, currency: 'EUR', charge_basis: 'PER_PERSON', pricing_status: 'KNOWN', review_status: 'CONFIRMED', mandatory: true }]
  }, { check_in: '2027-01-01', check_out: '2027-01-03', rooms: 1, guests: 2, breakfast: 'none' });
  assert.equal(result.baseAmount, null);
  assert.equal(result.knownMandatoryFees, null);
  assert.equal(result.knownSubtotal, null);
  assert.equal(result.currency, null);
  assert.equal(result.complete, false);
});

test('a case can be rejected with a reason even when comparison is insufficient', () => {
  const result = validateApproval({
    status: 'REJECTED', note: 'Supplier quote lacks essential dates.',
    comparison: { case_revision: 3, result: 'INSUFFICIENT_DATA' }, caseRevision: 3,
    criticalFields: [], costs: []
  });
  assert.deepEqual(result, { ok: true });
});
