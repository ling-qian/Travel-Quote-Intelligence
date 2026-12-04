export function nightsBetween(checkIn, checkOut) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(checkIn || '')) || !/^\d{4}-\d{2}-\d{2}$/.test(String(checkOut || ''))) return null;
  const a = Date.parse(`${checkIn}T00:00:00Z`);
  const b = Date.parse(`${checkOut}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b) || b <= a) return null;
  return Math.round((b - a) / 86400000);
}

export function calculateCost(offer, requirements) {
  const amount = typeof offer.quoted_amount === 'number' && Number.isFinite(offer.quoted_amount) ? offer.quoted_amount : null;
  const amountType = offer.amount_type || 'UNKNOWN';
  const quoteCurrency = offer.currency ? String(offer.currency).toUpperCase() : null;
  const fields = Array.isArray(offer.fields) ? offer.fields : null;
  const isVerified = key => { const f = fields?.find(item => item.key === key); return fields === null ? true : !!f && ['CONFIRMED','REVISED'].includes(f.status); };
  const amountVerified = isVerified('quoted_amount');
  const currencyVerified = isVerified('currency');
  const taxVerified = isVerified('tax_status');
  const breakfastVerified = requirements.breakfast !== 'required' || isVerified('breakfast_status');
  const unverifiedCriticalFields = ['quoted_amount','currency','tax_status', ...(requirements.breakfast === 'required' ? ['breakfast_status'] : [])].filter(key => !isVerified(key));
  const nights = nightsBetween(requirements.check_in, requirements.check_out);
  let base = null;
  let basis = amountType;
  // AI-drafted amount/currency values must not enter any monetary calculation before human review.
  if (amountVerified && currencyVerified && amount !== null && ['TOTAL', 'KNOWN_SUBTOTAL'].includes(amountType)) base = amount;
  if (amountVerified && currencyVerified && amount !== null && amountType === 'PER_NIGHT' && nights !== null && Number.isInteger(requirements.rooms) && requirements.rooms > 0) {
    base = amount * nights * requirements.rooms;
    basis = `PER_NIGHT × ${nights} nights × ${requirements.rooms} rooms`;
  }

  const fees = Array.isArray(offer.fees) ? offer.fees : [];
  const feeReviewResolved = f => !f.review_status || ['CONFIRMED','REVISED'].includes(f.review_status);
  const feeAmount = f => {
    if (!currencyVerified || f.amount === null || f.amount === undefined || f.amount === '' || !Number.isFinite(Number(f.amount)) || !quoteCurrency || String(f.currency || '').toUpperCase() !== quoteCurrency) return null;
    switch (f.charge_basis) {
      case 'PER_STAY': return Number(f.amount);
      case 'PER_ROOM_PER_NIGHT': return nights !== null && Number.isInteger(requirements.rooms) && requirements.rooms > 0 ? Number(f.amount) * nights * requirements.rooms : null;
      case 'PER_PERSON': return Number.isInteger(requirements.guests) && requirements.guests > 0 ? Number(f.amount) * requirements.guests : null;
      case 'PER_PERSON_PER_NIGHT': return nights !== null && Number.isInteger(requirements.guests) && requirements.guests > 0 ? Number(f.amount) * nights * requirements.guests : null;
      default: return null;
    }
  };
  const feePricingStatus = f => f.pricing_status || f.status || 'UNKNOWN';
  const knownMandatory = fees.filter(f => f.mandatory !== false && feeReviewResolved(f) && ['KNOWN','EXCLUDED'].includes(feePricingStatus(f)) && feeAmount(f) !== null);
  const knownOptional = fees.filter(f => f.mandatory === false && feeReviewResolved(f) && ['KNOWN','EXCLUDED'].includes(feePricingStatus(f)) && feeAmount(f) !== null);
  const unresolvedFee = f => !feeReviewResolved(f) || ['UNKNOWN', 'NOT_STATED'].includes(feePricingStatus(f))
    || (['KNOWN','EXCLUDED'].includes(feePricingStatus(f)) && feeAmount(f) === null);
  const unknownMandatory = fees.filter(f => f.mandatory !== false && unresolvedFee(f)).map(f => f.name || '未说明费用');
  const unknownOptional = fees.filter(f => f.mandatory === false && unresolvedFee(f)).map(f => f.name || '可选费用未说明');
  const excludedMandatory = fees.filter(f => f.mandatory !== false && feePricingStatus(f) === 'EXCLUDED').map(f => f.name || '不包含费用');
  const mandatoryFees = knownMandatory.reduce((sum, f) => sum + feeAmount(f), 0);
  const optionalFees = knownOptional.reduce((sum, f) => sum + feeAmount(f), 0);
  const knownTotal = base === null ? null : roundMoney(base + mandatoryFees);
  // TOTAL and a verified PER_NIGHT rate can produce a complete estimate.
  // KNOWN_SUBTOTAL can never be promoted to a complete total by assumption.
  const complete = ['TOTAL','PER_NIGHT'].includes(amountType) && knownTotal !== null && unknownMandatory.length === 0 && amountVerified && currencyVerified && taxVerified && breakfastVerified;

  return {
    currency: currencyVerified ? quoteCurrency : null,
    currencyVerified,
    quotedAmount: amount,
    amountType,
    amountVerified,
    baseAmount: base === null ? null : roundMoney(base),
    calculationBasis: basis,
    knownMandatoryFees: currencyVerified ? roundMoney(mandatoryFees) : null,
    knownOptionalFees: currencyVerified ? roundMoney(optionalFees) : null,
    knownSubtotal: knownTotal,
    unknownMandatoryFees: unknownMandatory,
    unknownOptionalFees: unknownOptional,
    excludedMandatoryFees: excludedMandatory,
    unverifiedCriticalFields,
    deposit: offer.terms?.deposit_amount ?? null,
    depositIsCost: false,
    complete,
    status: complete ? 'COMPLETE' : 'INCOMPLETE'
  };
}

export function compareOffers(requirements, offers) {
  if (!Array.isArray(offers) || offers.length < 2) {
    return { result: 'INSUFFICIENT_DATA', summary: '至少需要两份酒店报价才能进行比较。', differences: [], comparableCount: offers?.length || 0 };
  }
  const keyMap = [
    ['check_in', '入住日期'], ['check_out', '退房日期'], ['rooms', '房间数'], ['guests', '入住人数']
  ];
  const differences = [];
  let missingCore = false;
  for (const [key, label] of keyMap) {
    const expected = requirements[key];
    if (expected === null || expected === undefined || expected === '') { missingCore = true; continue; }
    for (const offer of offers) {
      const got = offer.conditions?.[key];
      if (got === null || got === undefined || got === '') {
        missingCore = true;
        differences.push({ field: key, label, expected, actual: '未人工确认', supplier: offer.supplier || '未识别供应商', severity: 'MISSING_DATA' });
      } else if (String(got) !== String(expected)) {
        differences.push({ field: key, label, expected, actual: got, supplier: offer.supplier || '未识别供应商', severity: 'BLOCKING' });
      }
    }
  }
  // Currency is necessary to compare money; it must be confirmed, not inferred from the case.
  for (const offer of offers) {
    if (!/^[A-Z]{3}$/.test(String(offer.currency || ''))) {
      missingCore = true;
      differences.push({ field: 'currency', label: '报价币种', expected: '已核实 ISO 4217 币种', actual: '未人工确认', supplier: offer.supplier || '未识别供应商', severity: 'MISSING_DATA' });
    }
  }
  if (missingCore) return { result: 'INSUFFICIENT_DATA', summary: '至少一份报价缺少用于同需求判断或金额比较的已核实关键字段；不能作出可靠比较。', differences, comparableCount: offers.length };
  if (differences.some(d => d.severity === 'BLOCKING')) return { result: 'NOT_COMPARABLE', summary: '报价与当前住宿需求不一致，不能直接比较价格。', differences, comparableCount: offers.length };

  // A required breakfast must be evidenced before an offer can be judged against the case.
  let breakfastMissing = false;
  for (const offer of offers) {
    const breakfast = offer.terms?.breakfast_status;
    if (requirements.breakfast === 'required' && (breakfast === null || breakfast === undefined || breakfast === '')) {
      breakfastMissing = true;
      differences.push({ field: 'breakfast_status', label: '早餐条件', expected: '必须包含早餐', actual: '未人工确认', supplier: offer.supplier || '未识别供应商', severity: 'MISSING_DATA' });
    } else if (requirements.breakfast === 'required' && breakfast === 'EXCLUDED') {
      differences.push({ field: 'breakfast_status', label: '早餐条件', expected: '必须包含早餐', actual: '不包含早餐', supplier: offer.supplier || '未识别供应商', severity: 'BLOCKING' });
    }
  }
  if (breakfastMissing) return { result: 'INSUFFICIENT_DATA', summary: '当前案例要求含早餐，但至少一份报价的早餐条件尚未核实。', differences, comparableCount: offers.length };
  if (differences.some(d => d.severity === 'BLOCKING')) return { result: 'NOT_COMPARABLE', summary: '至少一份报价不满足当前明确的住宿服务要求。', differences, comparableCount: offers.length };

  const material = [];
  const termFields = [
    ['breakfast_status', '早餐条件'], ['tax_status', '税费条件'], ['cancellation_policy', '取消政策']
  ];
  for (const [field, label] of termFields) {
    const values = offers.map(o => o.terms?.[field] ?? null);
    const missingIndices = values.map((v, i) => v === null || v === '' ? i : -1).filter(i => i >= 0);
    if (missingIndices.length) {
      for (const i of missingIndices) material.push({ field, label, expected: '需要核实', actual: '未人工确认', supplier: offers[i].supplier || '未识别供应商', severity: 'MISSING_DATA' });
    }
    const knownValues = values.filter(v => v !== null && v !== '');
    if (new Set(knownValues.map(v => String(v))).size > 1) {
      for (let i = 1; i < offers.length; i++) {
        if (values[i] !== null && values[i] !== '' && values[i] !== values[0]) material.push({ field, label, expected: values[0] ?? '未确认', actual: values[i], supplier: offers[i].supplier || '未识别供应商', severity: 'MATERIAL' });
      }
    }
  }
  return {
    result: material.length ? 'COMPARABLE_WITH_DIFFERENCES' : 'SAME_REQUIREMENT',
    summary: material.length ? '基础住宿需求一致，但部分服务条件缺失或存在重要差异；价格不应脱离条件单独排名。' : '基础需求与已识别服务条件一致；仍需核查各报价的完整性及有效期。',
    differences: material,
    comparableCount: offers.length
  };
}

export function validateApproval({ status, comparison, caseRevision, criticalFields, costs, note }) {
  // Rejecting a case must remain possible when data is missing or quotes are incomparable.
  // A rejection is not an approval and should not be blocked by comparison readiness.
  if (status === 'REJECTED') {
    if (String(note || '').trim().length < 5) return { ok: false, error: 'REJECTION_NOTE_REQUIRED' };
    return { ok: true };
  }
  if (!['APPROVED', 'APPROVED_WITH_EXCEPTIONS'].includes(status)) return { ok: false, error: 'INVALID_APPROVAL_STATUS' };
  if (!comparison || comparison.case_revision !== caseRevision) return { ok: false, error: 'COMPARISON_STALE' };
  if (['NOT_COMPARABLE', 'INSUFFICIENT_DATA'].includes(comparison.result)) return { ok: false, error: 'OFFERS_NOT_COMPARABLE' };
  if (status === 'APPROVED') {
    if (criticalFields.some(f => !['CONFIRMED', 'REVISED'].includes(f.status))) return { ok: false, error: 'CRITICAL_FIELDS_UNRESOLVED' };
    if (costs.some(c => !c.complete)) return { ok: false, error: 'COSTS_INCOMPLETE' };
    return { ok: true };
  }
  if (String(note || '').trim().length < 8) return { ok: false, error: 'EXCEPTION_NOTE_REQUIRED' };
  const coreKeys = new Set(['quoted_amount', 'currency', 'amount_type', 'check_in', 'check_out', 'rooms', 'guests']);
  if (criticalFields.some(f => coreKeys.has(f.key) && !['CONFIRMED', 'REVISED'].includes(f.status))) {
    return { ok: false, error: 'CORE_FIELDS_UNRESOLVED' };
  }
  return { ok: true };
}

export function roundMoney(value) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function normalizeExtractionField(field) {
  const value = field?.value ?? null;
  const quote = String(field?.evidence_quote || '').trim();
  const location = String(field?.evidence_location || '').trim();
  const status = value === null || value === '' || !quote || !location ? 'UNKNOWN' : 'PENDING';
  return { ...field, status, value };
}
