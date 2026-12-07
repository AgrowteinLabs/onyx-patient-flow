import axios from "axios";
import { API_BASE_URL } from "@/lib/api-config";
import { getAuthToken, refreshAuthToken } from "@/lib/api-request";

const abdmAxios = axios.create({
  baseURL: API_BASE_URL,
  timeout: 15000,
});

abdmAxios.interceptors.request.use((config) => {
  const token = getAuthToken();
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  config.headers["ngrok-skip-browser-warning"] = "true";
  return config;
});

abdmAxios.interceptors.response.use(undefined, async (error) => {
  const config = error.config;
  if (error.response?.status !== 401 || !config || config.abdmRetried) throw error;
  config.abdmRetried = true;
  await refreshAuthToken();
  return abdmAxios.request(config);
});

const evidenceKey = "onyx.abdm.sandbox.requests";

function recordRequestEvidence(response: import("axios").AxiosResponse | undefined) {
  const requestId = response?.headers["x-abdm-request-id"];
  const route = response?.config.url?.split("?")[0]
    .replace(/^\/api\/abdm\/(?!returning-patient\/)[^/]+/, "/api/abdm/:profileId");
  if (!response || !requestId || !route || new URL(API_BASE_URL).hostname !== "dev-api.onyxhealthplus.com") return;

  try {
    const existing = JSON.parse(sessionStorage.getItem(evidenceKey) || "[]");
    const entries = Array.isArray(existing) ? existing.slice(-99) : [];
    sessionStorage.setItem(evidenceKey, JSON.stringify([...entries, {
      requestId,
      route,
      status: response.status,
      time: new Date().toISOString(),
    }]));
  } catch {
    // Evidence storage must not interrupt verification when the browser blocks storage.
  }
}

export interface AbdmAlreadyLinkedData {
  abhaNumberMasked?: string;
  existingPatientCode?: string | null;
  existsOnAnotherAccount?: boolean;
}

export interface AbdmError {
  httpStatus: number;
  code: string | null;
  addressExists?: boolean;
  error: string;
  data?: AbdmAlreadyLinkedData | Record<string, any> | null;
}

export interface RequestOtpResult {
  txnId: string;
  channel?: string;
  message?: string;
  maskedMobile?: string;
  kycVerified?: boolean;
}

export interface VerifiedAbhaProfile {
  name?: string;
  gender?: string;
  dateOfBirth?: string;
  yearOfBirth?: string;
  mobile?: string;
  mobileMasked?: string;
  email?: string | null;
  address?: string;
  district?: string;
  city?: string;
  state?: string;
  pincode?: string;
  locked?: string[];
  editable?: string[];
}

export interface VerifiedAbhaDetails {
  profile?: VerifiedAbhaProfile;
  mobileUpdate?: { offered: boolean; reason?: string };
}

export interface CreateVerifyResult extends VerifiedAbhaDetails {
  txnId?: string;
  abhaNumber: string;
  abhaAddress: string;
  abhaStatus: "LINKED" | "DEACTIVATED" | "NONE";
  alreadyExisted?: boolean;
  isNew?: boolean;
  mobile?: string;
  aadhaarMobile?: string;
}

export interface CreateMobileVerifyResult {
  txnId: string;
  mobileVerified: boolean;
}

export interface AddressSuggestionsResult {
  txnId: string;
  suggestions: string[];
}

export interface SetAbhaAddressResult {
  abhaAddress: string;
  abhaStatus: "LINKED";
}

export interface MobileSearchAccount {
  abhaAddress?: string;
  index: number | string;
  abhaNumber: string;
  name: string;
}

export interface MobileSearchResult {
  txnId: string | null;
  accounts: MobileSearchAccount[];
  noAbha: boolean;
  message?: string;
}

export interface ConnectVerifyResult extends VerifiedAbhaDetails {
  abhaNumber?: string;
  abhaAddress?: string;
  abhaStatus?: "LINKED" | "DEACTIVATED" | "NONE";
  requiresSelection?: boolean;
  txnId?: string;
  accounts?: Array<{
    abhaNumber: string;
    name: string;
    abhaStatus: "ACTIVE" | "DEACTIVATED";
    abhaAddress?: string;
  }>;
}

export interface ConnectSelectResult extends VerifiedAbhaDetails {
  abhaNumber: string;
  abhaAddress: string;
  abhaStatus: "LINKED";
}

export interface CardVerifyResult {
  cardPng: string; // base64 string
  abhaStatus: "LINKED" | "DEACTIVATED";
  abhaAddress: string;
}

export interface UnlinkResult {
  abhaStatus: "NONE";
}

export type ConnectIdentifierType =
  | "abha-number"
  | "abha-address"
  | "aadhaar"
  | "mobile"
  | "mobile-index";

export type OtpChannel = "aadhaar" | "mobile";

/**
 * Formats live ABHA number input as NN-NNNN-NNNN-NNNN (max 14 digits).
 */
export function formatAbhaInput(raw: string): string {
  const digits = raw.replace(/\D/g, "").slice(0, 14);
  const parts: string[] = [];
  if (digits.length > 0) parts.push(digits.slice(0, 2));
  if (digits.length > 2) parts.push(digits.slice(2, 6));
  if (digits.length > 6) parts.push(digits.slice(6, 10));
  if (digits.length > 10) parts.push(digits.slice(10, 14));
  return parts.join("-");
}

/**
 * Formats a 14-digit ABHA number as NN-NNNN-NNNN-NNNN for display,
 * while preserving already-masked values such as 91-XXXX-XXXX-8857.
 */
export function formatAbhaDisplay(raw?: string | null): string {
  if (!raw) return "";
  const compact = raw.replace(/[\s-]/g, "");
  if (/^\d{14}$/.test(compact)) {
    return `${compact.slice(0, 2)}-${compact.slice(2, 6)}-${compact.slice(6, 10)}-${compact.slice(10, 14)}`;
  }
  return raw;
}

/**
 * Normalizes raw ABDM backend/gateway error strings into user-friendly messages
 * per W6/W7 requirements while preserving required test-case messages.
 */
export function formatAbdmErrorMessage(err: Partial<AbdmError> | undefined, fallback: string): string {
  const raw = (err?.error || "").trim();
  if (!raw) return fallback;

  const lower = raw.toLowerCase();

  // Replace raw ABDM field validation text like "loginId: LoginId is invalid"
  if (lower.includes("loginid") && lower.includes("invalid")) {
    return "Please enter a valid ABHA Number or ABHA Address.";
  }

  // Friendly 30-minute OTP lockout message
  if (
    lower.includes("30 min") ||
    lower.includes("30-min") ||
    lower.includes("lockout") ||
    lower.includes("locked") ||
    (lower.includes("exceeded") && lower.includes("otp")) ||
    (lower.includes("too many") && lower.includes("attempt"))
  ) {
    return "Try again in 30 minutes, or use another way to connect.";
  }

  if (err?.httpStatus === 429) {
    return "Please wait a moment and try again.";
  }

  return raw;
}

async function handleRequest<T>(requestPromise: Promise<any>): Promise<T> {
  try {
    const response = await requestPromise;
    recordRequestEvidence(response);
    const body = response.data;

    if (body && body.status === "fail") {
      throw {
        httpStatus: response.status || 400,
        code: body.code || null,
        addressExists: body.addressExists === true,
        error: body.error || "Request failed",
        data: body.data ?? null,
      } satisfies AbdmError;
    }

    return (body && body.data) !== undefined ? body.data : body;
  } catch (err: any) {
    if (err.httpStatus) {
      throw err;
    }
    if (axios.isAxiosError(err)) {
      const response = err.response;
      recordRequestEvidence(response);
      const status = response?.status || 500;
      const responseData = response?.data;

      throw {
        httpStatus: status,
        code: responseData?.code || null,
        addressExists: responseData?.addressExists === true,
        error: responseData?.error || responseData?.message || err.message || "Network or server error",
        data: responseData?.data ?? null,
      } satisfies AbdmError;
    }
    throw {
      httpStatus: 500,
      code: null,
      error: err.message || "An unexpected error occurred",
      data: null,
    } satisfies AbdmError;
  }
}

export const createRequestOtp = async (
  profileId: string,
  aadhaar: string,
  options: { acceptedConsent: true } | { resendOf: string }
): Promise<RequestOtpResult> => {
  const details = "resendOf" in options ? { resendOf: options.resendOf } : {
    consent: {
      code: "abha-enrollment",
      version: "1.4",
      declarations: [true, false, true, true, true],
      operatorConfirmed: true,
      beneficiaryConfirmed: true,
    },
  };
  return handleRequest<RequestOtpResult>(
    abdmAxios.post(`/api/abdm/${profileId}/create/request-otp`, { aadhaar, ...details })
  );
};

export const createVerify = async (
  profileId: string,
  txnId: string,
  otp: string,
  mobile: string
): Promise<CreateVerifyResult> => {
  return handleRequest<CreateVerifyResult>(
    abdmAxios.post(`/api/abdm/${profileId}/create/verify`, { txnId, otp, mobile })
  );
};

export const createMobileRequestOtp = async (
  profileId: string,
  txnId: string,
  mobile: string
): Promise<RequestOtpResult> => {
  return handleRequest<RequestOtpResult>(
    abdmAxios.post(`/api/abdm/${profileId}/create/mobile/request-otp`, { txnId, mobile })
  );
};

export const createMobileVerify = async (
  profileId: string,
  txnId: string,
  otp: string
): Promise<CreateMobileVerifyResult> => {
  return handleRequest<CreateMobileVerifyResult>(
    abdmAxios.post(`/api/abdm/${profileId}/create/mobile/verify`, { txnId, otp })
  );
};

export const getAddressSuggestions = async (
  profileId: string,
  txnId: string
): Promise<AddressSuggestionsResult> => {
  return handleRequest<AddressSuggestionsResult>(
    abdmAxios.get(`/api/abdm/${profileId}/create/address-suggestions`, {
      params: { txnId },
    })
  );
};

export const setAbhaAddress = async (
  profileId: string,
  txnId: string,
  abhaAddress: string
): Promise<SetAbhaAddressResult> => {
  return handleRequest<SetAbhaAddressResult>(
    abdmAxios.post(`/api/abdm/${profileId}/create/address`, { txnId, abhaAddress })
  );
};

export const connectAddressSearch = (profileId: string, abhaAddress: string) =>
  handleRequest<{ authMethods: OtpChannel[] }>(
    abdmAxios.post(`/api/abdm/${profileId}/connect/address-search`, { abhaAddress })
  );

export function otpDestination(result: RequestOtpResult): string {
  if (!result.maskedMobile) return result.message || "";
  if (result.message?.includes(result.maskedMobile)) return result.message;
  return [result.message, `OTP destination ${result.maskedMobile}`].filter(Boolean).join(" ");
}

export const connectMobileSearch = async (
  profileId: string,
  mobile: string
): Promise<MobileSearchResult> => {
  return handleRequest<MobileSearchResult>(
    abdmAxios.post(`/api/abdm/${profileId}/connect/mobile-search`, { mobile })
  );
};

export const connectRequestOtp = async (
  profileId: string,
  identifierType: ConnectIdentifierType,
  identifier: string,
  options?: { otpVia?: OtpChannel; txnId?: string; resendOf?: string }
): Promise<RequestOtpResult> => {
  const payload: Record<string, string> = {
    identifierType,
    identifier,
  };
  if (options?.resendOf) payload.resendOf = options.resendOf;
  if (options?.otpVia) {
    payload.otpVia = options.otpVia;
  }
  if (options?.txnId) {
    payload.txnId = options.txnId;
  }
  return handleRequest<RequestOtpResult>(
    abdmAxios.post(`/api/abdm/${profileId}/connect/request-otp`, payload)
  );
};

export const connectVerify = async (
  profileId: string,
  txnId: string,
  otp: string
): Promise<ConnectVerifyResult> => {
  return handleRequest<ConnectVerifyResult>(
    abdmAxios.post(`/api/abdm/${profileId}/connect/verify`, { txnId, otp })
  );
};

export const connectSelect = async (
  profileId: string,
  txnId: string,
  abhaNumber: string
): Promise<ConnectSelectResult> => {
  return handleRequest<ConnectSelectResult>(
    abdmAxios.post(`/api/abdm/${profileId}/connect/select`, { txnId, abhaNumber })
  );
};

export const cardRequestOtp = async (
  profileId: string,
  resendOf?: string
): Promise<RequestOtpResult> => {
  return handleRequest<RequestOtpResult>(
    abdmAxios.post(`/api/abdm/${profileId}/card/request-otp`, { resendOf })
  );
};

export const cardVerify = async (
  profileId: string,
  txnId: string,
  otp: string
): Promise<CardVerifyResult> => {
  return handleRequest<CardVerifyResult>(
    abdmAxios.post(`/api/abdm/${profileId}/card/verify`, { txnId, otp })
  );
};

export const requestAbhaMobileUpdateOtp = (profileId: string, mobile: string) =>
  handleRequest<RequestOtpResult>(
    abdmAxios.post(`/api/abdm/${profileId}/profile/mobile/request-otp`, { mobile })
  );

export const verifyAbhaMobileUpdate = (profileId: string, txnId: string, otp: string) =>
  handleRequest<{ updated: boolean; profile?: VerifiedAbhaProfile }>(
    abdmAxios.post(`/api/abdm/${profileId}/profile/mobile/verify`, { txnId, otp })
  );

export const unlinkAbha = async (
  profileId: string
): Promise<UnlinkResult> => {
  return handleRequest<UnlinkResult>(
    abdmAxios.delete(`/api/abdm/${profileId}/link`)
  );
};
