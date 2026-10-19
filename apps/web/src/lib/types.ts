// Shapes the SkyScore API returns (see /openapi.json).
import type { LandCover, MonitorResult, NeighbourPeak, Offer, Policy, Polygon, RainfallMonth, ScoreResult, SeasonResult } from "@skyscore/engine";

export type { MonitorResult, Offer, Policy, Polygon, ScoreResult, SeasonResult };

export interface Frame {
  sceneId: string;
  date: string;
  bbox: [number, number, number, number];
}

export interface OpticalPoint {
  date: string;
  ndvi: number;
  cloud?: number;
  water?: number;
  clear: boolean;
  sceneId: string;
}
export interface RadarPoint {
  date: string;
  rvi: number;
  vvDb: number;
  vhDb?: number;
}

export interface Analysis {
  id: string;
  status: string;
  source: string;
  ready: boolean;
  error?: string | null;
  asOf: string;
  polygon: Polygon;
  areaHa: number;
  centroid: [number, number];
  bbox: [number, number, number, number];
  photosFound: number;
  clearPhotos: number;
  radarPasses: number;
  seasons: SeasonResult[];
  score: ScoreResult;
  offer: Offer | null;
  landCover: LandCover;
  neighbours: NeighbourPeak[];
  series: { optical: OpticalPoint[]; radar: RadarPoint[] };
  rainfall: RainfallMonth[];
  frames: Frame[];
  sources: string[];
}

export interface Farmer {
  id: string;
  firstName: string;
  lastName: string;
  name: string;
  phone: string;
  gender: string | null;
  birthYear: number | null;
  age: number | null;
  bvnMasked: string | null;
  bvnVerified: boolean;
  bvnCheckedAt: string | null;
  hub: string | null;
  trained: boolean;
  /** The cooperative, association or aggregator company the farmer borrows through. */
  collective: CollectiveRef | null;
  memberRole: MemberRole;
  joinedAt: string | null;
  language: string;
  accountNo: string | null;
  priorOnTimeLoans: number;
  consentAt: string | null;
  ussdPinSet: boolean;
  smsOk: boolean;
  createdAt: string;
}

export interface Farm {
  id: string;
  name: string;
  farmerId: string | null;
  farmerName: string | null;
  crop: string;
  cropLabel: string;
  plantingMonth: number | null;
  areaHa: number;
  lng: number;
  lat: number;
  place: string | null;
  state: string | null;
  tenure: string | null;
  mapMethod: string | null;
  polygon: Polygon;
  analysisId: string | null;
  createdAt: string;
  application: { id: string; status: string; score: number | null; band: string | null; decision: string | null; ghost: boolean; seasonYear: number } | null;
  loan: { id: string; state: string; health: string; principal: number } | null;
  /** The field's live land evidence (or its latest rejected one). */
  land: LandRecord | null;
}

export type CollectiveKind = "COOPERATIVE" | "ASSOCIATION" | "COMPANY";
export type CollectiveStatus = "PENDING" | "VERIFIED" | "SUSPENDED";
export type MemberRole = "MEMBER" | "CHAIR" | "SECRETARY" | "TREASURER";

export interface CollectiveRef {
  id: string;
  name: string;
  kind: CollectiveKind;
  status: CollectiveStatus;
}

export interface Collective extends CollectiveRef {
  kindLabel: string;
  registrar: string | null;
  regNo: string | null;
  registeredOn: string | null;
  cvn: string | null;
  membersDeclared: number | null;
  state: string | null;
  lga: string | null;
  address: string | null;
  chairName: string | null;
  chairPhone: string | null;
  secretaryName: string | null;
  secretaryPhone: string | null;
  bankName: string | null;
  accountNo: string | null;
  accountName: string | null;
  offtaker: string | null;
  statusNote: string | null;
  verifiedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CollectiveRow extends Collective {
  members: number;
  women: number;
  openLoans: number;
  exposure: number;
  membersInArrears: number;
  arrears: number;
  closedLoans: number;
  repaidLoans: number;
  lent: number;
  landWaiting: number;
}

export interface CollectiveDetail extends Collective {
  verifiedByName: string | null;
  createdBy: string | null;
  book: {
    exposure: number;
    openLoans: number;
    arrears: { loanId: string; farmerId: string; name: string; dueDate: string; owed: number }[];
    closedLoans: number;
    repaidLoans: number;
    onTimeLoans: number;
    lent: number;
    limit: number;
  };
  members: {
    id: string;
    name: string;
    gender: string | null;
    age: number | null;
    phone: string;
    role: MemberRole;
    joinedAt: string | null;
    fields: number;
    hectares: number;
    landVerified: number;
    landWaiting: number;
    repaidOnTime: number;
    latestLoan: { id: string; state: string; health: string } | null;
  }[];
  events: EventRow[];
}

export type Tenure = "CERTIFICATE_OF_OCCUPANCY" | "CUSTOMARY_RIGHT" | "ALLOCATION_LETTER" | "FAMILY_LAND" | "LEASE" | "COLLECTIVE_LAND";

export interface LandRecord {
  id: string;
  tenure: Tenure;
  tenureLabel: string;
  documentRef: string | null;
  issuedBy: string;
  issuedOn: string | null;
  validUntil: string | null;
  holderName: string;
  holderRelation: string | null;
  holderConsent: boolean;
  attestedBy: string;
  boundaryWitness: string;
  status: "SUBMITTED" | "VERIFIED" | "REJECTED" | "REPLACED";
  note: string | null;
  capturedBy: string | null;
  capturedByName: string | null;
  capturedAt: string;
  checkedByName: string | null;
  checkedAt: string | null;
}

/** One thing that must hold before an approved offer becomes a loan. */
export interface ReadinessCheck {
  key: "collective" | "standing" | "exposure" | "land" | "lease";
  ok: boolean;
  label: string;
  detail: string;
}

export interface Application {
  id: string;
  status: string;
  seasonYear: number;
  /** This season's crop: a field can be rotated from one season to the next. */
  crop: string;
  cropLabel: string;
  /** A legume sown between the main crop's rows, if any. */
  companionCrop: string | null;
  companionLabel: string | null;
  plantingMonth: number | null;
  score: number | null;
  band: string | null;
  decision: string | null;
  ghost: boolean;
  offer: Offer | null;
  officerNote: string | null;
  decidedAt: string | null;
  otpPending: boolean;
  /** A signed paper consent form an agent captured, waiting for an officer. */
  consentForm: { ref: string; by: string | null; byName?: string | null; at: string | null } | null;
  createdAt: string;
  analysisId: string | null;
  analysisStatus: string | null;
  analysisSource: string | null;
  loanId: string | null;
  farm: Farm | null;
  farmer: Farmer | null;
  /** The borrower of record: the collective that applied for its member. */
  collective: CollectiveRef | null;
  assessment?: { asOf: string; seasons: SeasonResult[]; score: ScoreResult; offer: Offer | null; clearPhotos: number; photosFound: number } | null;
  /** On approved and referred applications: what must hold before the loan opens. */
  readiness?: ReadinessCheck[] | null;
  events?: EventRow[];
}

export interface Voucher {
  code: string;
  loanId: string;
  tranche: number;
  amount: number;
  items: { name: string; unit: string; qty: number; amount: number }[];
  status: string;
  dealerId: string | null;
  dealerName: string | null;
  issuedAt: string | null;
  expiresAt: string | null;
  redeemedAt: string | null;
  settledAt: string | null;
  farmerName: string | null;
  farmerPhoneMasked: string | null;
  crop: string | null;
}

export interface JournalEntry {
  id: number;
  kind: string;
  memo: string;
  postings: { account: string; debit: number; credit: number }[];
  createdAt: string;
}

export interface SeasonChart {
  plantingDate: string;
  plantedAround: string | null;
  from: string;
  to: string;
  upTo: string;
  greenupWindow: [string, string];
  observed: OpticalPoint[];
  radar: RadarPoint[];
  expected: { date: string; ndvi: number }[];
  frames: Frame[];
}

export interface Repayment {
  id: string;
  amount: number;
  channel: string;
  bank_reference: string | null;
  recorded_by_name: string | null;
  created_at: string;
}

export interface Payout {
  id: string;
  kind: "DEALER_PAYOUT" | "INSURANCE_CLAIM";
  loan_id: string | null;
  dealer_id: string | null;
  dealer_name?: string | null;
  voucher_code: string | null;
  amount: number;
  beneficiary_name: string | null;
  bank_name: string | null;
  account_no: string | null;
  status: "PENDING" | "SETTLED" | "FAILED";
  bank_reference: string | null;
  note: string | null;
  settled_by_name?: string | null;
  settled_at: string | null;
  created_at: string;
}

export interface Loan {
  id: string;
  applicationId: string;
  state: string;
  crop: string;
  cropLabel: string;
  companionCrop: string | null;
  companionLabel: string | null;
  principal: number;
  interest: number;
  insurance: number;
  total: number;
  tranche1: number;
  tranche2: number;
  outstanding: number;
  repaid: number;
  insurancePaid: number;
  disbursed: number;
  seasonYear: number;
  plantingDate: string;
  dueDate: string;
  paymentRef: string;
  health: string;
  monitor: MonitorResult | null;
  monitoredAt: string | null;
  createdAt: string;
  updatedAt: string;
  farm: Farm | null;
  farmer: Farmer | null;
  collective: CollectiveRef | null;
  vouchers: Voucher[];
  journal?: JournalEntry[];
  alerts?: AlertRaw[];
  events?: EventRow[];
  repayments?: Repayment[];
  payouts?: Payout[];
  season?: SeasonChart | null;
}

export interface AlertRaw {
  id: string;
  loan_id: string;
  type: string;
  severity: string;
  title: string;
  detail: string;
  status: string;
  created_at: string;
}
export interface Alert {
  id: string;
  loanId: string | null;
  farmId: string | null;
  type: string;
  severity: string;
  title: string;
  detail: string;
  status: string;
  createdAt: string;
  ackBy: string | null;
  ackAt: string | null;
  farmName: string | null;
  farmerId: string | null;
  farmerName: string | null;
  farmerPhone: string | null;
  lng: number | null;
  lat: number | null;
}

export interface EventRow {
  id: number;
  entity: string;
  entityId?: string;
  entity_id?: string;
  type: string;
  message: string;
  actor?: string | null;
  actor_name?: string | null;
  createdAt?: string;
  created_at?: string;
}

export interface Summary {
  businessDate: string;
  farmers: number;
  farms: number;
  hectares: number;
  applications: { total: number; byStatus: Record<string, number> };
  ghostFarmsBlocked: number;
  ghostHectaresBlocked: number;
  averageScore: number | null;
  loans: { total: number; byState: Record<string, number>; active: number };
  health: Record<string, number>;
  money: { approved: number; disbursed: number; outstanding: number; repaid: number; insurancePaid: number };
  repaymentRate: number | null;
  /** Share of closed loans repaid in full by their due date. */
  onTimeRate: number | null;
  closedLoans: number;
  lens: BookLens;
  collectives: { total: number; verified: number; pending: number; suspended: number; inArrears: number; farmersWithout: number };
  /** Land evidence captured in the field, waiting for an officer. */
  landWaiting: number;
  alertsOpen: number;
  dealers: number;
  settlement: { pending: number; pendingValue: number };
}

export interface MapFeature {
  type: "Feature";
  geometry: Polygon;
  properties: {
    farmId: string;
    name: string;
    farmer: string | null;
    crop: string;
    cropLabel: string;
    areaHa: number;
    lng: number;
    lat: number;
    place: string | null;
    applicationStatus: string | null;
    score: number | null;
    band: string | null;
    ghost: boolean;
    loanId: string | null;
    loanState: string | null;
    health: string | null;
    status: string;
  };
}

export interface Dealer {
  id: string;
  name: string;
  owner: string | null;
  phone: string | null;
  address: string | null;
  state: string | null;
  lng: number | null;
  lat: number | null;
  bankName: string | null;
  accountNo: string | null;
  accountNoMasked: string | null;
  accountName: string | null;
  active: boolean;
  vouchersRedeemed: number;
  valueRedeemed: number;
  payoutsPending: number;
  vouchers?: Voucher[];
  payouts?: { id: string; amount: number; status: string; bank_reference: string | null; voucher_code: string | null; created_at: string; settled_at: string | null }[];
}

export interface Sms {
  id: number;
  to_phone: string;
  body: string;
  kind: string;
  provider: string | null;
  status: "QUEUED" | "SENT" | "FAILED";
  error: string | null;
  created_at: string;
}

export interface StaffMember {
  id: string;
  email: string;
  name: string;
  phone: string | null;
  role: "officer" | "agent" | "dealer" | "admin";
  dealerId: string | null;
  dealerName: string | null;
  title: string | null;
  active: boolean;
  mustChangePassword: boolean;
  createdAt: string;
}

export interface GenderGroup {
  gender: "female" | "male" | "unknown";
  farmers: number;
  applications: number;
  approvalRate: number | null;
  loans: number;
  principal: number;
  averageLoan: number | null;
  perHectare: number | null;
  averageHa: number | null;
  repaymentRate: number | null;
  onTimeRate: number | null;
  closedLoans: number;
}

/** Who the book lends to. The score never uses gender or age; these figures measure the gap. */
export interface BookLens {
  gender: GenderGroup[];
  women: { shareOfFarmers: number | null; shareOfLoans: number | null; shareOfPrincipal: number | null };
  youth: { maxAge: number; shareOfFarmers: number | null; shareOfBorrowers: number | null };
}

export interface ReturningFarmer {
  farmerId: string;
  name: string;
  gender: string | null;
  hub: string | null;
  farmId: string;
  farmName: string;
  areaHa: number;
  lastLoan: { id: string; state: string; crop: string; principal: number; seasonYear: number; dueDate: string; repaidOn: string | null; onTime: boolean };
  repaidOnTimeLoans: number;
  nextSeason: number;
  nextLimit: number;
  status: "READY" | "APPLIED" | "OWES";
  nextApplication: { id: string; status: string } | null;
  collective: { id: string; name: string; status: CollectiveStatus } | null;
  /** What has to be in place before next season's loan can open. */
  needs: ("collective" | "verification" | "land")[];
}

export interface Stats {
  farmers: number;
  hectares: number;
  loans: number;
  disbursed: number;
  repaymentRate: number | null;
  onTimeRate: number | null;
  closedLoans: number;
  activeLoans: number;
  womenShareOfLoans: number | null;
  youthShareOfBorrowers: number | null;
  ghostFarmsBlocked: number;
  averageScore: number | null;
  photosRead: number;
  radarPasses: number;
  photosOnRecord: number;
  fieldsAnalysed: number;
}

export interface Meta {
  version: string;
  businessDate: string;
  /** The operator-issued USSD code, once there is one. */
  ussdCode: string | null;
  crops: {
    key: string;
    label: string;
    hausa: string;
    plantMonth: number;
    maturityDays: number;
    yieldT: number;
    pricePerT: number;
    /** Farm-gate price each month, January first, as a share of the yearly average. */
    priceIndex: number[];
    /** Legumes that can be sown between this crop's rows. */
    companions: string[];
    items: { key: string; name: string; unit: string; qtyPerHa: number; unitPrice: number; tranche: 1 | 2 }[];
  }[];
}
