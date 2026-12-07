import { AbdmConsentStep } from "./AbdmConsentStep";
import React, { useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { updateProfile } from "@/services/profile.service";
import { useOtpTimer } from "@/hooks/useOtpTimer";
import {
  Shield,
  Smartphone,
  Fingerprint,
  Loader2,
  ArrowLeft,
  CheckCircle2,
  AlertTriangle,
  Eye,
  EyeOff,
  UserCheck,
  Sparkles,
} from "lucide-react";
import {
  createRequestOtp,
  createVerify,
  createMobileRequestOtp,
  createMobileVerify,
  getAddressSuggestions,
  setAbhaAddress as setAbhaAddressApi,
  connectMobileSearch,
  connectAddressSearch,
  otpDestination,
  requestAbhaMobileUpdateOtp,
  verifyAbhaMobileUpdate,
  VerifiedAbhaDetails,
  VerifiedAbhaProfile,
  connectRequestOtp,
  connectVerify,
  connectSelect,
  formatAbhaInput,
  formatAbhaDisplay,
  formatAbdmErrorMessage,
  AbdmError,
  AbdmAlreadyLinkedData,
  ConnectIdentifierType,
  OtpChannel,
  MobileSearchAccount,
} from "@/services/abdm.service";

interface AbdmFlowDialogProps {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  profileId: string;
  profileName: string;
  profileGender?: string;
  profileDob?: string;
  onSuccess: () => void;
  onVerifiedProfile?: (profileId: string, profile: VerifiedAbhaProfile) => void;
  onSwitchProfileByCode?: (patientCode: string) => void;
  onOpenCard?: () => void;
}

type FlowStep =
  | "choice"
  | "consent"
  | "create_input"
  | "create_otp"
  | "create_mobile_request"
  | "create_mobile_otp"
  | "create_address"
  | "address_taken"
  | "create_success"
  | "connect_input"
  | "connect_select"
  | "connect_otp"
  | "already_linked"
  | "verified_profile"
  | "update_mobile"
  | "update_mobile_otp";

export const AbdmFlowDialog: React.FC<AbdmFlowDialogProps> = ({
  isOpen,
  onOpenChange,
  profileId,
  profileName,
  profileGender,
  profileDob,
  onSuccess,
  onVerifiedProfile,
  onSwitchProfileByCode,
  onOpenCard,
}) => {
  const { toast } = useToast();
  const otpTimer = useOtpTimer(60, 2);

  const [step, setStep] = useState<FlowStep>("choice");
  const [loading, setLoading] = useState(false);
  const [inlineError, setInlineError] = useState<string | null>(null);
  const [showCreateAbhaCta, setShowCreateAbhaCta] = useState(false);

  // Flow State Variables
  const [choice, setChoice] = useState<"create" | "connect">("create");
  const [txnId, setTxnId] = useState("");
  const [creationTxnId, setCreationTxnId] = useState("");
  const [firstOtpTxnId, setFirstOtpTxnId] = useState("");
  const [otpMessage, setOtpMessage] = useState("");
  const [addressLookup, setAddressLookup] = useState<{ address: string; authMethods: OtpChannel[] } | null>(null);
  const [otp, setOtp] = useState("");

  // Create Flow state
  const [aadhaar, setAadhaar] = useState("");
  const [showAadhaar, setShowAadhaar] = useState(false);
  const [consentChecked, setConsentChecked] = useState(false);
  const [communicationMobile, setCommunicationMobile] = useState("");
  const [isDifferentCommMobile, setIsDifferentCommMobile] = useState(false);
  const [addressSuggestions, setAddressSuggestions] = useState<string[]>([]);
  const [abhaAddressInput, setAbhaAddressInput] = useState("");
  const [createdAbhaNumber, setCreatedAbhaNumber] = useState("");
  const [createdAbhaAddress, setCreatedAbhaAddress] = useState("");
  const maskedCommunicationMobile = `******${communicationMobile.slice(-4)}`;
  const customAddress = abhaAddressInput.trim();
  const addressLocalPart = customAddress.replace(/@sbx$/i, "");
  const addressLength = addressLocalPart.length + "@sbx".length;
  const addressRules = [
    { message: "8-18 characters including @sbx", valid: addressLength >= 8 && addressLength <= 18 },
    { message: "Use letters, numbers, dots or underscores", valid: /^[A-Za-z0-9._]+$/.test(addressLocalPart) },
    { message: "Use at most one dot and one underscore", valid: !/\..*\.|_.*_/.test(addressLocalPart) },
    { message: "Start and end with a letter or number", valid: /^[A-Za-z0-9](?:.*[A-Za-z0-9])?$/.test(addressLocalPart) },
  ];
  const validAddress = addressSuggestions.includes(customAddress) || addressRules.every((rule) => rule.valid);
  const [verifiedDetails, setVerifiedDetails] = useState<VerifiedAbhaDetails>({});
  const [profileEmail, setProfileEmail] = useState("");
  const [profileMobile, setProfileMobile] = useState("");
  const [newAbhaMobile, setNewAbhaMobile] = useState("");
  const verifiedProfile = verifiedDetails.profile;
  const canEditEmail = verifiedProfile?.editable?.includes("email") && !verifiedProfile.locked?.includes("email");
  const canEditMobile = verifiedProfile?.editable?.includes("mobile") && !verifiedProfile.locked?.includes("mobile");

  // Connect Flow state
  const [identifierType, setIdentifierType] = useState<
    "abha-number" | "aadhaar" | "mobile" | "abha-address"
  >("abha-number");
  const [identifier, setIdentifier] = useState("");
  const [showConnectAadhaar, setShowConnectAadhaar] = useState(false);
  const [connectConsentChecked, setConnectConsentChecked] = useState(false);
  const [otpVia, setOtpVia] = useState<OtpChannel>("mobile");
  const availableAddressMethods = addressLookup?.address === identifier.trim() ? addressLookup.authMethods : null;
  const requiresAadhaarConsent = identifierType === "aadhaar" ||
    ((identifierType === "abha-number" || identifierType === "abha-address") && otpVia === "aadhaar");
  const [otpChannelLabel, setOtpChannelLabel] = useState<string>("");

  // Mobile-search / selection state (W1)
  const [searchTxnId, setSearchTxnId] = useState("");
  const [mobileAccounts, setMobileAccounts] = useState<MobileSearchAccount[]>([]);
  const [selectedAccountIndex, setSelectedAccountIndex] = useState<string>("");
  const [legacyAccounts, setLegacyAccounts] = useState<
    Array<{ abhaNumber: string; name: string; abhaStatus: string; abhaAddress?: string }>
  >([]);
  const [selectedAbhaNumber, setSelectedAbhaNumber] = useState("");

  // 409 Already Linked Comparison state (W2)
  const [alreadyLinkedInfo, setAlreadyLinkedInfo] = useState<AbdmAlreadyLinkedData | null>(null);

  const resetState = () => {
    setStep("choice");
    setTxnId("");
    setCreationTxnId("");
    setFirstOtpTxnId("");
    setOtpMessage("");
    setVerifiedDetails({});
    setProfileEmail("");
    setProfileMobile("");
    setNewAbhaMobile("");
    setAddressLookup(null);
    setOtp("");
    setAadhaar("");
    setShowAadhaar(false);
    setConsentChecked(false);
    setCommunicationMobile("");
    setIsDifferentCommMobile(false);
    setAddressSuggestions([]);
    setAbhaAddressInput("");
    setCreatedAbhaNumber("");
    setCreatedAbhaAddress("");
    setIdentifierType("abha-number");
    setIdentifier("");
    setShowConnectAadhaar(false);
    setConnectConsentChecked(false);
    setOtpVia("mobile");
    setOtpChannelLabel("");
    setSearchTxnId("");
    setMobileAccounts([]);
    setSelectedAccountIndex("");
    setLegacyAccounts([]);
    setSelectedAbhaNumber("");
    setAlreadyLinkedInfo(null);
    setInlineError(null);
    setShowCreateAbhaCta(false);
    otpTimer.reset();
  };

  const handleOpenChangeInternal = (open: boolean) => {
    if (!open) {
      if (loading) return;
      if (createdAbhaNumber && step !== "create_success" && step !== "already_linked") onSuccess();
      resetState();
    }
    onOpenChange(open);
  };

  const rememberVerifiedDetails = (details: VerifiedAbhaDetails) => {
    if (details.profile) onVerifiedProfile?.(profileId, details.profile);
    setVerifiedDetails(details);
    setProfileEmail(details.profile?.email || "");
    setProfileMobile(details.profile?.mobile || "");
  };

  const finishVerification = (details: VerifiedAbhaDetails) => {
    onSuccess();
    if (details.mobileUpdate?.offered) {
      setStep("update_mobile");
    } else if (details.profile) {
      setStep("verified_profile");
    } else if (choice === "create") {
      setStep("create_success");
    } else {
      resetState();
      onOpenChange(false);
    }
  };

  const saveVerifiedContact = async () => {
    const email = profileEmail.trim();
    if (canEditEmail && email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setInlineError("Enter a valid email address.");
      return;
    }
    if (canEditMobile && profileMobile && !/^\d{10}$/.test(profileMobile)) {
      setInlineError("Please enter a valid mobile number.");
      return;
    }
    const updates = {
      ...(canEditEmail && email ? { email } : {}),
      ...(canEditMobile && profileMobile ? { phone_number: ["91", profileMobile] } : {}),
    };
    setLoading(true);
    setInlineError(null);
    try {
      if (Object.keys(updates).length) await updateProfile(profileId, updates);
      onSuccess();
      if (choice === "create") setStep("create_success");
      else {
        resetState();
        onOpenChange(false);
      }
    } catch {
      setInlineError("Could not save the Onyx contact details. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  const handleMobileUpdateError = (error: unknown) => {
    const failure = error as AbdmError;
    setOtp("");
    if (failure.code === "LOGIN_REQUIRED") {
      setChoice("connect");
      setIdentifierType("abha-number");
      setIdentifier("");
      setStep("connect_input");
    } else if (failure.code === "TRANSACTION_EXPIRED" || failure.code === "ABDM-1017") {
      setStep("update_mobile");
    }
    setInlineError(failure.error || "Could not update the ABHA mobile. Please try again.");
  };

  const sendMobileUpdateOtp = async () => {
    if (!/^\d{10}$/.test(newAbhaMobile)) return;
    setLoading(true);
    setInlineError(null);
    try {
      const result = await requestAbhaMobileUpdateOtp(profileId, newAbhaMobile);
      setTxnId(result.txnId);
      setOtpMessage(otpDestination(result));
      setOtp("");
      setStep("update_mobile_otp");
    } catch (error) {
      handleMobileUpdateError(error);
    } finally {
      setLoading(false);
    }
  };

  const confirmMobileUpdate = async () => {
    if (!/^\d{6}$/.test(otp)) return;
    setLoading(true);
    setInlineError(null);
    try {
      const result = await verifyAbhaMobileUpdate(profileId, txnId, otp);
      if (result.updated !== true) {
        setInlineError("ABDM did not confirm the mobile update.");
        return;
      }
      const details = { profile: result.profile || verifiedDetails.profile };
      rememberVerifiedDetails(details);
      toast({ title: "ABHA mobile updated" });
      finishVerification(details);
    } catch (error) {
      handleMobileUpdateError(error);
    } finally {
      setLoading(false);
    }
  };

  const handleAlreadyLinked409 = (err: AbdmError): boolean => {
    if (err.httpStatus === 409 && err.code === "ABHA_ALREADY_LINKED") {
      setOtp("");
      setInlineError(null);
      setAlreadyLinkedInfo((err.data as AbdmAlreadyLinkedData) || {});
      setStep("already_linked");
      return true;
    }
    return false;
  };

  const handleAbdmError = (err: any, customMessage: string) => {
    const abdmErr = err as AbdmError;
    if (abdmErr.code === "OTP_METHOD_NOT_OFFERED") {
      setAddressLookup(null);
      setStep("connect_input");
      setInlineError(abdmErr.error || "Search again for the available OTP methods.");
      return;
    }
    if (abdmErr.code === "TRANSACTION_EXPIRED" ||
        (choice === "create" && /invalid or expired token|unknown or expired creation/i.test(abdmErr.error || ""))) {
      setTxnId("");
      setOtp("");
      otpTimer.reset();
      setOtpMessage("");
      const enrolling = step.startsWith("create_") || step === "address_taken";
      const creationFollowup = enrolling && step !== "create_otp" && step !== "create_input";
      setStep(enrolling ? "create_input" : "connect_input");
      setInlineError(creationFollowup
        ? "Your creation session expired. Start again within the 30-minute transaction window."
        : "Your session expired. Request a new OTP. OTP transactions are valid for 10 minutes.");
      return;
    }
    if (["create_otp", "create_mobile_otp", "connect_otp"].includes(step)) {
      setInlineError(abdmErr.error || customMessage);
      return;
    }
    if (abdmErr.httpStatus === 400 && !abdmErr.code && abdmErr.error === "Invalid parameters") {
      setInlineError(customMessage);
      return;
    }
    if (abdmErr.error?.toLowerCase().includes("loginid") && identifierType === "aadhaar") {
      setInlineError("Aadhaar Number is not valid");
      return;
    }
    setInlineError(formatAbdmErrorMessage(abdmErr, customMessage));
  };

  const switchToCreateFlow = () => {
    setInlineError(null);
    setShowCreateAbhaCta(false);
    setOtp("");
    otpTimer.reset();
    if (identifierType === "aadhaar") setAadhaar(identifier);
    if (identifierType === "mobile") setCommunicationMobile(identifier);
    setConsentChecked(false);
    setChoice("create");
    setStep("consent");
  };

  const loadAddressSuggestionsAndProceed = async (activeTxnId: string) => {
    setStep("create_address");
    try {
      const res = await getAddressSuggestions(profileId, activeTxnId);
      setTxnId(res.txnId || activeTxnId);
      setAddressSuggestions(res.suggestions || []);
      if (res.suggestions && res.suggestions.length > 0) {
        setAbhaAddressInput(res.suggestions[0]);
      }
    } catch (err) {
      handleAbdmError(err, "Failed to load ABHA address suggestions.");
    }
  };

  /* =========================================================
     CREATE FLOW LOGIC (W5, W7)
     ========================================================= */
  const handleCreateRequestOtp = async () => {
    if (aadhaar.length !== 12 || !/^\d{12}$/.test(aadhaar)) {
      setInlineError("Aadhaar Number is not valid");
      return;
    }
    if (!consentChecked) {
      setStep("consent");
      return;
    }

    setLoading(true);
    setInlineError(null);
    try {
      const res = await createRequestOtp(profileId, aadhaar, { acceptedConsent: true });
      setTxnId(res.txnId);
      setFirstOtpTxnId(res.txnId);
      setOtpMessage(otpDestination(res));
      setOtp("");
      otpTimer.reset();
      otpTimer.start();
      setStep("create_otp");
    } catch (err: any) {
      const abdmErr = err as AbdmError;
      if (abdmErr.httpStatus === 409 && abdmErr.code === "HIS-3005") {
        setInlineError(
          "This Aadhaar does not have a linked mobile number in UIDAI records. You cannot create a new ABHA. Please link a mobile number or choose 'Connect' if you already have an ABHA."
        );
      } else {
        handleAbdmError(err, "Failed to request Aadhaar OTP.");
      }
    } finally {
      setLoading(false);
    }
  };

  const recoverCreateOtpTransaction = (error: AbdmError) => {
    const invalidTransaction = error.code === "txnId" || error.code === "ABDM-1017" ||
      error.code === "TRANSACTION_EXPIRED" || (error.code === "OTP_FAILED" && error.httpStatus === 400);
    if (!invalidTransaction) return false;

    setTxnId("");
    setFirstOtpTxnId("");
    setOtp("");
    setOtpMessage("");
    otpTimer.reset();
    setStep("create_input");
    setInlineError(error.error || "The Aadhaar OTP session is no longer valid. Request a new OTP.");
    return true;
  };

  const handleCreateVerify = async () => {
    if (!/^\d{6}$/.test(otp)) {
      setInlineError("Please enter a valid 6-digit OTP.");
      return;
    }
    if (!/^\d{10}$/.test(communicationMobile)) {
      setInlineError("Please enter a valid mobile number.");
      return;
    }

    setLoading(true);
    setInlineError(null);
    try {
      const res = await createVerify(profileId, txnId, otp, communicationMobile);
      rememberVerifiedDetails(res);
      const nextTxnId = res.txnId;
      setCreationTxnId(nextTxnId || "");
      setTxnId(nextTxnId || "");
      setOtp("");
      setCreatedAbhaNumber(res.abhaNumber || "");
      setCreatedAbhaAddress(res.abhaAddress || "");

      // If Aadhaar already had an ABHA, it is linked immediately
      if (!nextTxnId) {
        finishVerification(res);
        return;
      }

      // Check if communication mobile differs from Aadhaar-linked mobile (CRT_ABHA_109 vs 108)
      const aadhaarLast10 = res.aadhaarMobile
        ? res.aadhaarMobile.replace(/\D/g, "").slice(-10)
        : null;
      const needsCommMobileOtp =
        isDifferentCommMobile ||
        (aadhaarLast10 !== null && aadhaarLast10 !== communicationMobile);

      if (needsCommMobileOtp) {
        setStep("create_mobile_request");
        await sendCommunicationOtp(nextTxnId);
        return;
      }

      // Same mobile (CRT_ABHA_108): proceed directly to ABHA address step (CRT_ABHA_112)
      await loadAddressSuggestionsAndProceed(nextTxnId);
    } catch (err: any) {
      const abdmErr = err as AbdmError;
      if (handleAlreadyLinked409(abdmErr) || recoverCreateOtpTransaction(abdmErr)) return;

      setOtp("");
      setInlineError(abdmErr.error || "Aadhaar OTP verification failed.");
    } finally {
      setLoading(false);
    }
  };

  const handleCreateResendOtp = async () => {
    if (!otpTimer.canResend) return;
    setLoading(true);
    setInlineError(null);
    try {
      const res = await createRequestOtp(profileId, aadhaar, { resendOf: firstOtpTxnId });
      setTxnId(res.txnId);
      setOtpMessage(otpDestination(res));
      setOtp("");
      otpTimer.recordResend();
      toast({
        title: "OTP Resent",
        description: "A fresh OTP has been sent to your Aadhaar-linked mobile.",
      });
    } catch (err) {
      if (!recoverCreateOtpTransaction(err as AbdmError)) {
        handleAbdmError(err, "Failed to resend OTP.");
      }
    } finally {
      setLoading(false);
    }
  };

  const sendCommunicationOtp = async (creationTxnId: string) => {
    setLoading(true);
    setInlineError(null);
    try {
      const res = await createMobileRequestOtp(profileId, creationTxnId, communicationMobile);
      setTxnId(res.txnId);
      setOtpMessage(otpDestination(res));
      otpTimer.reset();
      otpTimer.start();
      setStep("create_mobile_otp");
    } catch (err) {
      handleAbdmError(err, "Failed to send the communication mobile OTP.");
    } finally {
      setLoading(false);
    }
  };

  const retryAddressSuggestions = async () => {
    setLoading(true);
    setInlineError(null);
    try {
      await loadAddressSuggestionsAndProceed(txnId);
    } finally {
      setLoading(false);
    }
  };

  const handleCreateMobileVerify = async () => {
    if (!/^\d{6}$/.test(otp)) {
      setInlineError("Please enter a valid 6-digit OTP.");
      return;
    }

    setLoading(true);
    setInlineError(null);
    try {
      const res = await createMobileVerify(profileId, txnId, otp);
      const nextTxnId = res.txnId || txnId;
      setTxnId(nextTxnId);
      setOtp("");
      await loadAddressSuggestionsAndProceed(nextTxnId);
    } catch (err: any) {
      const abdmErr = err as AbdmError;
      setOtp("");
      if (abdmErr.httpStatus === 422) {
        setInlineError(abdmErr.error || "Invalid OTP. Please enter a valid OTP.");
      } else {
        handleAbdmError(err, "Communication mobile verification failed.");
      }
    } finally {
      setLoading(false);
    }
  };

  const handleCreateMobileResendOtp = async () => {
    if (!otpTimer.canResend) return;
    setLoading(true);
    setInlineError(null);
    try {
      const res = await createMobileRequestOtp(profileId, creationTxnId, communicationMobile);
      setTxnId(res.txnId);
      setOtpMessage(otpDestination(res));
      setOtp("");
      otpTimer.recordResend();
      toast({
        title: "OTP Resent",
        description: `A fresh OTP has been sent to ${maskedCommunicationMobile}.`,
      });
    } catch (err) {
      handleAbdmError(err, "Failed to resend mobile OTP.");
    } finally {
      setLoading(false);
    }
  };

  const handleSetAbhaAddress = async () => {
    const trimmed = abhaAddressInput.trim();
    if (!validAddress) {
      setInlineError("Choose a suggestion or enter an address that meets the rules.");
      return;
    }

    setLoading(true);
    setInlineError(null);
    try {
      const res = await setAbhaAddressApi(profileId, txnId, trimmed);
      setCreatedAbhaAddress(res.abhaAddress || trimmed);
      finishVerification(verifiedDetails);
    } catch (err: any) {
      const abdmErr = err as AbdmError;
      if (handleAlreadyLinked409(abdmErr)) return;
      if (abdmErr.addressExists) {
        setStep("address_taken");
        return;
      }
      if (abdmErr.code === "TRANSACTION_EXPIRED" || /invalid or expired token|unknown or expired creation/i.test(abdmErr.error || "")) {
        handleAbdmError(err, "Your session expired, start again.");
      } else {
        setInlineError(abdmErr.error || "Could not set ABHA address. Please try another.");
      }
    } finally {
      setLoading(false);
    }
  };

  /* =========================================================
     CONNECT FLOW LOGIC (W1, W2, W3, W4, W6, W7)
     ========================================================= */
  const handleConnectSubmitInput = async () => {
    const trimmed = identifier.trim();
    setShowCreateAbhaCta(false);

    if (identifierType === "abha-number") {
      const digits = trimmed.replace(/\D/g, "");
      if (digits.length !== 14) {
        setInlineError("Please enter a valid 14-digit ABHA Number.");
        return;
      }
    } else if (identifierType === "aadhaar") {
      if (!/^\d{12}$/.test(trimmed)) {
        setInlineError("Aadhaar Number is not valid");
        return;
      }
    } else if (identifierType === "mobile") {
      if (!/^\d{10}$/.test(trimmed)) {
        setInlineError("Please enter a valid mobile number.");
        return;
      }
    } else if (identifierType === "abha-address") {
      if (!trimmed) {
        setInlineError("Please enter your ABHA Address (e.g. name@sbx).");
        return;
      }
    }

    if (requiresAadhaarConsent && (identifierType !== "abha-address" || availableAddressMethods) && !connectConsentChecked) {
      setStep("consent");
      return;
    }

    setLoading(true);
    setInlineError(null);

    try {
      // W1: Mobile login in ABDM's order (list ABHAs first, then OTP)
      if (identifierType === "mobile") {
        const searchRes = await connectMobileSearch(profileId, trimmed);
        if (searchRes.noAbha || !searchRes.accounts || searchRes.accounts.length === 0) {
          setInlineError(
            searchRes.message ||
              "ABHA details not found. We did not find any ABHA number linked to this mobile number. Please use an ABHA-linked mobile number."
          );
          setShowCreateAbhaCta(true);
          return;
        }
        if (!searchRes.txnId) throw new Error("Missing mobile search transaction.");
        setSearchTxnId(searchRes.txnId);
        setMobileAccounts(searchRes.accounts);
        setSelectedAccountIndex("");
        setLegacyAccounts([]);
        setStep("connect_select");
        return;
      }

      if (identifierType === "abha-address" && availableAddressMethods && !availableAddressMethods.includes(otpVia)) {
        setInlineError("Choose an available OTP method.");
        return;
      }
      if (identifierType === "abha-address" && !availableAddressMethods) {
        const result = await connectAddressSearch(profileId, trimmed);
        const authMethods = result.authMethods.filter((method) => method === "mobile" || method === "aadhaar");
        setAddressLookup({ address: trimmed, authMethods });
        setConnectConsentChecked(false);
        if (authMethods.length) {
          setOtpVia(authMethods[0]);
          if (authMethods.length === 1 && authMethods[0] === "aadhaar") setStep("consent");
        }
        else setInlineError("No OTP methods are available for this ABHA address.");
        return;
      }

      // W3 & W4: ABHA Number and ABHA Address support otpVia
      const options =
        identifierType === "abha-number" || identifierType === "abha-address"
          ? { otpVia }
          : undefined;

      const res = await connectRequestOtp(
        profileId,
        identifierType as ConnectIdentifierType,
        trimmed,
        options
      );
      setTxnId(res.txnId);
      setFirstOtpTxnId(res.txnId);
      setOtpMessage(otpDestination(res));
      setOtpChannelLabel(res.channel || (options?.otpVia ?? ""));
      setOtp("");
      otpTimer.reset();
      otpTimer.start();
      setStep("connect_otp");
    } catch (err: any) {
      const abdmErr = err as AbdmError;
      if (
        identifierType === "aadhaar" &&
        (abdmErr.code === "NO_ACTIVE_ABHA" ||
          abdmErr.code === "ABDM-1114" ||
          (abdmErr.error || "").toLowerCase().includes("not found"))
      ) {
        setShowCreateAbhaCta(true);
      }
      if (abdmErr.code === "ABDM-1114" && identifierType === "mobile") {
        setShowCreateAbhaCta(true);
      }
      handleAbdmError(err, "Failed to request verification OTP.");
    } finally {
      setLoading(false);
    }
  };

  const handleMobileAccountPickRequestOtp = async () => {
    if (!selectedAccountIndex) {
      setInlineError("Please select an ABHA account.");
      return;
    }

    setLoading(true);
    setInlineError(null);
    try {
      const res = await connectRequestOtp(profileId, "mobile-index", selectedAccountIndex, {
        txnId: searchTxnId,
      });
      setSearchTxnId("");
      setTxnId(res.txnId);
      setFirstOtpTxnId(res.txnId);
      setOtpMessage(otpDestination(res));
      setOtpChannelLabel(res.channel || "mobile");
      setOtp("");
      otpTimer.reset();
      otpTimer.start();
      setStep("connect_otp");
    } catch (err) {
      handleAbdmError(err, "Failed to send OTP for the selected ABHA.");
    } finally {
      setLoading(false);
    }
  };

  const handleConnectVerify = async () => {
    if (!/^\d{6}$/.test(otp)) {
      setInlineError("Please enter a valid 6-digit OTP.");
      return;
    }

    setLoading(true);
    setInlineError(null);
    try {
      const res = await connectVerify(profileId, txnId, otp);
      if (res.requiresSelection && res.accounts && res.accounts.length > 0) {
        setLegacyAccounts(res.accounts);
        setMobileAccounts([]);
        setTxnId(res.txnId || txnId);
        setSelectedAbhaNumber(res.accounts[0].abhaNumber);
        setStep("connect_select");
      } else if (res.abhaNumber) {
        toast({
          title: "ABHA Connected",
          description: `Successfully linked ABHA ${formatAbhaDisplay(res.abhaNumber)} to your profile.`,
        });
        rememberVerifiedDetails(res);
        finishVerification(res);
      } else {
        throw new Error("No linked ABHA returned.");
      }
    } catch (err: any) {
      const abdmErr = err as AbdmError;
      if (handleAlreadyLinked409(abdmErr)) return;

      setOtp("");
      if (abdmErr.code === "ABDM-1114" || abdmErr.code === "NO_ACTIVE_ABHA") {
        setInlineError(abdmErr.error || "No ABHA was found.");
        setShowCreateAbhaCta(true);
      } else if (abdmErr.httpStatus === 422) {
        setInlineError(abdmErr.error || "Invalid OTP. Please enter a valid OTP.");
      } else if (
        abdmErr.httpStatus === 400 &&
        (abdmErr.code === "OTP_FAILED" || abdmErr.code === "ABDM-1017")
      ) {
        setInlineError(abdmErr.error || "OTP has expired. Request a new code.");
      } else {
        handleAbdmError(err, "Verification failed.");
      }
    } finally {
      setLoading(false);
    }
  };

  const handleConnectResendOtp = async () => {
    if (!otpTimer.canResend) return;
    setLoading(true);
    setInlineError(null);
    try {
      let res;
      if (identifierType === "mobile") {
        // Each mobile-index request consumes its search transaction.
        const selected = mobileAccounts.find((account) => String(account.index) === selectedAccountIndex);
        const search = await connectMobileSearch(profileId, identifier.trim());
        const matches = search.accounts.filter(
          (account) => account.abhaNumber === selected?.abhaNumber && account.name === selected?.name
        );
        if (!search.txnId || matches.length !== 1) {
          setInlineError("The ABHA account list changed. Go back and search again.");
          return;
        }
        res = await connectRequestOtp(profileId, "mobile-index", String(matches[0].index), {
          txnId: search.txnId,
        });
      } else {
        res = await connectRequestOtp(
          profileId,
          identifierType,
          identifier.trim(),
          { resendOf: firstOtpTxnId, ...(identifierType === "aadhaar" ? {} : { otpVia }) }
        );
      }
      setTxnId(res.txnId);
      setOtpMessage(otpDestination(res));
      setOtpChannelLabel(res.channel || otpChannelLabel);
      setOtp("");
      otpTimer.recordResend();
      toast({
        title: "OTP Resent",
        description: "A fresh verification code has been sent.",
      });
    } catch (err) {
      handleAbdmError(err, "Failed to resend OTP.");
    } finally {
      setLoading(false);
    }
  };

  const handleLegacyConnectSelect = async () => {
    if (!selectedAbhaNumber) {
      setInlineError("Please select an ABHA account.");
      return;
    }

    setLoading(true);
    setInlineError(null);
    try {
      const res = await connectSelect(profileId, txnId, selectedAbhaNumber);
      toast({
        title: "ABHA Connected",
        description: `Successfully linked ABHA ${formatAbhaDisplay(res.abhaNumber)} to your profile.`,
      });
      rememberVerifiedDetails(res);
      finishVerification(res);
    } catch (err: any) {
      const abdmErr = err as AbdmError;
      if (handleAlreadyLinked409(abdmErr)) return;

      if (abdmErr.httpStatus === 409 && abdmErr.code === "DEACTIVATED") {
        setInlineError("The selected ABHA is deactivated nationally. Please select another account.");
      } else {
        handleAbdmError(err, "Failed to link selected ABHA.");
      }
    } finally {
      setLoading(false);
    }
  };

  const profileYob = profileDob ? new Date(profileDob).getFullYear() : null;

  const renderResendButton = (onResend: () => void) => (
    <div className="flex flex-wrap items-center justify-end gap-2">
      <span className="text-xs text-slate-600">{otpTimer.maxResends - otpTimer.resendCount} resends left</span>
      {otpTimer.hasReachedLimit ? (
        <span className="text-[10px] font-semibold text-rose-600">
          Maximum OTP resend attempts reached. Please try again after 30 mins
        </span>
      ) : (
        <button
          type="button"
          disabled={loading || !otpTimer.canResend}
          onClick={onResend}
          className="text-xs font-bold text-[#2563eb] hover:underline disabled:opacity-50 disabled:no-underline"
        >
          {otpTimer.isActive ? `Resend in ${otpTimer.secondsLeft}s` : "Resend OTP"}
        </button>
      )}
    </div>
  );

  return (
    <Dialog open={isOpen} onOpenChange={handleOpenChangeInternal}>
      <DialogContent className="sm:max-w-md max-h-[90dvh] overflow-y-auto rounded-[24px] p-6 border-none shadow-2xl bg-white/95 backdrop-blur-md">
        <DialogHeader className="relative">
          {["consent", "create_input", "create_otp", "connect_input", "connect_select", "connect_otp", "already_linked"].includes(step) && (
            <Button
              variant="ghost"
              size="icon"
              disabled={loading}
              aria-label="Go back"
              onClick={() => {
                setInlineError(null);
                setShowCreateAbhaCta(false);
                if (step === "consent") {
                  if (choice === "connect" && identifierType === "aadhaar") setIdentifierType("abha-number");
                  setStep(choice === "create" ? "choice" : "connect_input");
                }
                if (step === "create_input" || step === "connect_input") setStep("choice");
                if (step === "create_otp") setStep("create_input");
                if (step === "connect_select") setStep("connect_input");
                if (step === "connect_otp") {
                  setOtp("");
                  setStep("connect_input");
                }
                if (step === "already_linked") setStep("choice");
              }}
              className="absolute left-0 top-0 size-8 text-slate-400 hover:text-slate-700 rounded-full"
            >
              <ArrowLeft className="h-4 w-4" />
            </Button>
          )}

          <div className="flex justify-center mb-2 mt-4">
            <div
              className={`h-12 w-12 rounded-full border flex items-center justify-center ${
                step === "already_linked"
                  ? "bg-amber-50 text-amber-600 border-amber-200"
                  : step === "create_success"
                  ? "bg-emerald-50 text-emerald-600 border-emerald-200"
                  : "bg-gradient-to-r from-[#0ea5e9]/10 to-[#2563eb]/10 text-[#2563eb]"
              }`}
            >
              {step === "already_linked" ? (
                <AlertTriangle className="h-6 w-6" />
              ) : step === "create_success" ? (
                <CheckCircle2 className="h-6 w-6" />
              ) : (
                <Shield className="h-6 w-6" />
              )}
            </div>
          </div>

          <DialogTitle className="text-slate-800 font-extrabold text-xl text-center">
            {step === "consent" && "Aadhaar Consent"}
            {step === "choice" && "Link ABHA ID"}
            {step === "create_input" && "Create a new ABHA"}
            {step === "create_otp" && "Verify Aadhaar OTP"}
            {step === "create_mobile_request" && "Send Communication Mobile OTP"}
            {step === "create_mobile_otp" && "Verify Communication Mobile"}
            {step === "verified_profile" && "Review Verified Profile"}
            {step === "update_mobile" && "Update ABHA Mobile Number"}
            {step === "update_mobile_otp" && "Verify New ABHA Mobile Number"}
            {step === "address_taken" && "ABHA address already exists."}
            {step === "create_address" && "Choose Your ABHA Address"}
            {step === "create_success" && "ABHA Created & Linked"}
            {step === "connect_input" && "Connect Existing ABHA"}
            {step === "connect_select" && "Select ABHA Account"}
            {step === "connect_otp" && "Enter Verification OTP"}
            {step === "already_linked" && "ABHA Already Linked"}
          </DialogTitle>
          <DialogDescription className="text-slate-500 text-xs text-center px-4">
            {step === "choice" &&
              `Integrate India's Ayushman Bharat Digital Mission (ABDM) identity for ${profileName}.`}
            {step === "create_input" &&
              "Generate a unique national health ID using your Aadhaar number."}
            {step === "create_otp" &&
              "Enter the 6-digit verification code sent to your Aadhaar-linked mobile."}
            {step === "create_mobile_otp" &&
              `Enter the 6-digit OTP sent to your communication mobile (${maskedCommunicationMobile}).`}
            {step === "create_address" &&
              "Pick a suggested ABHA address or create your own."}
            {step === "create_success" &&
              "Your ABHA profile is now active and linked to this Onyx profile."}
            {step === "connect_input" &&
              "Use your existing ABHA number, ABHA address, Aadhaar, or mobile to connect."}
            {step === "connect_select" &&
              "Choose which ABHA account to link to this profile."}
            {step === "connect_otp" &&
              (otpChannelLabel
                ? `Enter the 6-digit OTP sent via ${otpChannelLabel.toUpperCase()}.`
                : "Enter the 6-digit OTP sent to your ABHA verification channel.")}
            {step === "already_linked" &&
              "This ABHA profile is already linked to HMIS Beneficiary ID."}
          </DialogDescription>
          {otpMessage && ["create_otp", "create_mobile_otp", "connect_otp"].includes(step) && (
            <p role="status" className="text-center text-sm text-slate-600">{otpMessage}</p>
          )}
        </DialogHeader>

        {/* Global Inline Error Banner */}
        {inlineError && (
          <div className="mx-2 mt-2 p-3 bg-rose-50 border border-rose-100 text-rose-700 text-xs rounded-xl font-medium leading-relaxed space-y-2">
            <p>{inlineError}</p>
            {showCreateAbhaCta && (
              <Button
                type="button"
                size="sm"
                onClick={switchToCreateFlow}
                className="bg-[#2563eb] hover:bg-[#2563eb]/90 text-white text-xs font-bold rounded-lg h-8"
              >
                Create ABHA
              </Button>
            )}
          </div>
        )}

        <div className="py-4 px-2 space-y-4">
          {/* STEP: CHOICE */}
          {step === "choice" && (
            <div className="space-y-4">
              <div
                onClick={() => setChoice("create")}
                className={`p-4 border rounded-2xl cursor-pointer transition-all flex items-start gap-4 ${
                  choice === "create"
                    ? "border-[#2563eb] bg-[#2563eb]/5 shadow-sm"
                    : "border-slate-100 hover:border-slate-200"
                }`}
              >
                <div
                  className={`h-8 w-8 rounded-full flex items-center justify-center ${
                    choice === "create" ? "bg-[#2563eb] text-white" : "bg-slate-100 text-slate-500"
                  }`}
                >
                  <Fingerprint className="h-4.5 w-4.5" />
                </div>
                <div className="flex-1">
                  <h4 className="font-extrabold text-slate-800 text-sm">Create a new ABHA</h4>
                  <p className="text-slate-500 text-[11px] mt-0.5">
                    Use your Aadhaar to generate a new secure digital health account instantly.
                  </p>
                </div>
              </div>

              <div
                onClick={() => setChoice("connect")}
                className={`p-4 border rounded-2xl cursor-pointer transition-all flex items-start gap-4 ${
                  choice === "connect"
                    ? "border-[#2563eb] bg-[#2563eb]/5 shadow-sm"
                    : "border-slate-100 hover:border-slate-200"
                }`}
              >
                <div
                  className={`h-8 w-8 rounded-full flex items-center justify-center ${
                    choice === "connect" ? "bg-[#2563eb] text-white" : "bg-slate-100 text-slate-500"
                  }`}
                >
                  <Smartphone className="h-4.5 w-4.5" />
                </div>
                <div className="flex-1">
                  <h4 className="font-extrabold text-slate-800 text-sm">Connect an existing ABHA</h4>
                  <p className="text-slate-500 text-[11px] mt-0.5">
                    Link an already registered ABHA via number, address, Aadhaar, or mobile OTP.
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* STEP: CREATE INPUT */}
          {step === "create_input" && (
            <div className="space-y-4 text-left">
              <div className="space-y-1.5">
                <Label htmlFor="aadhaar" className="text-xs font-bold text-slate-700">
                  Aadhaar Number *
                </Label>
                <div className="relative">
                  <Input
                    id="aadhaar"
                    type={showAadhaar ? "text" : "password"}
                    inputMode="numeric"
                    placeholder="Enter 12-digit Aadhaar number"
                    maxLength={12}
                    value={aadhaar}
                    onChange={(e) => {
                      const value = e.target.value;
                      setAadhaar(value.replace(/\D/g, "").slice(0, 12));
                      setInlineError(value && !/^\d{12}$/.test(value) ? "Aadhaar Number is not valid" : null);
                    }}
                    className="rounded-xl border border-slate-200 text-sm tracking-widest text-center pr-10"
                  />
                  <button
                    type="button"
                    onClick={() => setShowAadhaar((v) => !v)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                    aria-label={showAadhaar ? "Hide Aadhaar" : "Show Aadhaar"}
                  >
                    {showAadhaar ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>


            </div>
          )}

          {step === "consent" && (
            <AbdmConsentStep beneficiary={profileName} onAgree={() => {
              setInlineError(null);
              if (choice === "create") {
                setConsentChecked(true);
                setStep("create_input");
              } else {
                setConnectConsentChecked(true);
                setStep("connect_input");
              }
            }} />
          )}

          {/* STEP: CREATE OTP */}
          {step === "create_otp" && (
            <div className="space-y-4 text-left">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <Label htmlFor="create-otp" className="text-xs font-bold text-slate-700">
                    Enter 6-digit OTP *
                  </Label>
                  {renderResendButton(handleCreateResendOtp)}
                </div>
                <Input
                  id="create-otp"
                  inputMode="numeric"
                  placeholder="6-digit OTP"
                  maxLength={6}
                  value={otp}
                  onChange={(e) => {
                    setOtp(e.target.value.replace(/\D/g, "").slice(0, 6));
                    setInlineError(null);
                  }}
                  className="rounded-xl border border-slate-200 tracking-widest text-center"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="communication-mobile" className="text-xs font-bold text-slate-700">
                  Communication Mobile Number *
                </Label>
                <Input
                  id="communication-mobile"
                  inputMode="numeric"
                  placeholder="Enter 10-digit mobile number"
                  maxLength={10}
                  value={communicationMobile}
                  onChange={(e) => {
                    setCommunicationMobile(e.target.value.replace(/\D/g, "").slice(0, 10));
                    setInlineError(null);
                  }}
                  className="rounded-xl border border-slate-200 text-sm text-center"
                />
                <div className="flex items-center gap-2 pt-1">
                  <Checkbox
                    id="diff-comm-mobile"
                    disabled={loading}
                    checked={isDifferentCommMobile}
                    onCheckedChange={(checked) => setIsDifferentCommMobile(checked === true)}
                  />
                  <label
                    htmlFor="diff-comm-mobile"
                    className="text-[10px] text-slate-500 cursor-pointer select-none"
                  >
                    This mobile is different from my Aadhaar-linked mobile (verify via OTP)
                  </label>
                </div>
              </div>
            </div>
          )}

          {step === "verified_profile" && verifiedProfile && (
            <div className="grid gap-3 text-left">
              {[
                ["Name", verifiedProfile.name],
                ["Date of birth", verifiedProfile.dateOfBirth || verifiedProfile.yearOfBirth],
                ["Gender", verifiedProfile.gender],
                ["Address", verifiedProfile.address],
                ["District", verifiedProfile.district],
                ["State", verifiedProfile.state],
                ["PIN code", verifiedProfile.pincode],
              ].map(([label, value]) => value && (
                <label key={label} className="grid gap-1 text-sm">
                  {label}
                  <Input readOnly value={value} />
                </label>
              ))}
              <label className="grid gap-1 text-sm">
                Email
                <Input type="email" value={profileEmail} readOnly={!canEditEmail} onChange={(event) => setProfileEmail(event.target.value)} />
              </label>
              <label className="grid gap-1 text-sm">
                Onyx contact mobile
                <Input inputMode="numeric" value={profileMobile} readOnly={!canEditMobile}
                  onChange={(event) => setProfileMobile(event.target.value.replace(/\D/g, "").slice(0, 10))} />
              </label>
            </div>
          )}
          {step === "update_mobile" && (
            <label className="grid gap-2 text-left text-sm">
              Do you want to update the mobile number on your ABHA?
              <Input inputMode="numeric" maxLength={10} placeholder="New 10-digit mobile number"
                value={newAbhaMobile} onChange={(event) => setNewAbhaMobile(event.target.value.replace(/\D/g, ""))} />
            </label>
          )}
          {step === "update_mobile_otp" && (
            <label className="grid gap-2 text-left text-sm">
              {otpMessage || "Enter the OTP sent to the new mobile."}
              <Input inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={otp}
                onChange={(event) => setOtp(event.target.value.replace(/\D/g, ""))} />
            </label>
          )}

          {/* STEP: CREATE COMMUNICATION MOBILE OTP (W5 / CRT_ABHA_109) */}
          {step === "create_mobile_otp" && (
            <div className="space-y-4 text-left">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <Label htmlFor="create-mobile-otp" className="text-xs font-bold text-slate-700">
                    Enter Mobile OTP *
                  </Label>
                  {renderResendButton(handleCreateMobileResendOtp)}
                </div>
                <Input
                  id="create-mobile-otp"
                  inputMode="numeric"
                  placeholder="6-digit OTP"
                  maxLength={6}
                  value={otp}
                  onChange={(e) => {
                    setOtp(e.target.value.replace(/\D/g, "").slice(0, 6));
                    setInlineError(null);
                  }}
                  className="rounded-xl border border-slate-200 tracking-widest text-center"
                />
              </div>
            </div>
          )}

          {/* STEP: CREATE ABHA ADDRESS (W5 / CRT_ABHA_112) */}
          {step === "create_address" && (
            <div className="space-y-4 text-left">
              {addressSuggestions.length < 3 && (
                <Button type="button" variant="outline" size="sm" disabled={loading} onClick={retryAddressSuggestions}>
                  Reload address suggestions
                </Button>
              )}
              {addressSuggestions.length > 0 && (
                <div className="space-y-2">
                  <Label className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                    <Sparkles className="h-3.5 w-3.5 text-[#2563eb]" />
                    Suggested ABHA Addresses
                  </Label>
                  <div className="flex flex-wrap gap-2">
                    {addressSuggestions.slice(0, 5).map((suggestion) => (
                      <button
                        key={suggestion}
                        type="button"
                        onClick={() => {
                          setAbhaAddressInput(suggestion);
                          setInlineError(null);
                        }}
                        className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all ${
                          abhaAddressInput === suggestion
                            ? "border-[#2563eb] bg-[#2563eb]/10 text-[#2563eb]"
                            : "border-slate-200 bg-slate-50 text-slate-700 hover:border-slate-300"
                        }`}
                      >
                        {suggestion}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="space-y-1.5">
                <Label htmlFor="custom-abha-address" className="text-xs font-bold text-slate-700">
                  Custom ABHA Address *
                </Label>
                <Input
                  id="custom-abha-address"
                  placeholder="e.g. ravi.kumar1990"
                  value={abhaAddressInput}
                  onChange={(e) => {
                    setAbhaAddressInput(e.target.value.trim());
                    setInlineError(null);
                  }}
                  className="rounded-xl border border-slate-200 text-sm"
                />
                <ul aria-label="Custom address rules" className="space-y-1 text-xs">
                  {addressRules.map(({ message, valid }) => (
                    <li key={message} className={valid ? "text-emerald-700" : "text-rose-700"}>
                      {valid ? "Met" : "Required"} · {message}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          )}

          {/* STEP: CREATE SUCCESS (W7 / CRT_ABHA_113, 114) */}
          {step === "create_success" && (
            <div className="space-y-3 text-left">
              <div className="p-4 rounded-2xl bg-emerald-50/50 border border-emerald-200 space-y-2 text-xs">
                <div className="flex justify-between">
                  <span className="text-slate-500 font-medium">Profile:</span>
                  <span className="font-bold text-slate-800">{profileName}</span>
                </div>
                {createdAbhaNumber && (
                  <div className="flex justify-between">
                    <span className="text-slate-500 font-medium">ABHA Number:</span>
                    <span className="font-bold text-slate-800 font-mono">
                      {formatAbhaDisplay(createdAbhaNumber)}
                    </span>
                  </div>
                )}
                {createdAbhaAddress && (
                  <div className="flex justify-between">
                    <span className="text-slate-500 font-medium">ABHA Address:</span>
                    <span className="font-bold text-slate-800">{createdAbhaAddress}</span>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* STEP: CONNECT INPUT (W1, W3, W4, W6, W7) */}
          {step === "connect_input" && (
            <div className="space-y-4 text-left">
              <div className="space-y-1.5">
                <Label className="text-xs font-bold text-slate-700">Select Identifier Type *</Label>
                <div className="grid grid-cols-2 gap-2">
                  <Button
                    type="button"
                    disabled={loading}
                    variant={identifierType === "abha-number" ? "default" : "outline"}
                    onClick={() => {
                      setIdentifierType("abha-number");
                      setIdentifier("");
                      setConnectConsentChecked(false);
                      setInlineError(null);
                      setShowCreateAbhaCta(false);
                    }}
                    className="rounded-xl text-[11px] font-bold h-9"
                  >
                    ABHA Number
                  </Button>
                  <Button
                    type="button"
                    disabled={loading}
                    variant={identifierType === "aadhaar" ? "default" : "outline"}
                    onClick={() => {
                      setIdentifierType("aadhaar");
                      setStep("consent");
                      setIdentifier("");
                      setConnectConsentChecked(false);
                      setInlineError(null);
                      setShowCreateAbhaCta(false);
                    }}
                    className="rounded-xl text-[11px] font-bold h-9"
                  >
                    Aadhaar ID
                  </Button>
                  <Button
                    type="button"
                    disabled={loading}
                    variant={identifierType === "mobile" ? "default" : "outline"}
                    onClick={() => {
                      setIdentifierType("mobile");
                      setIdentifier("");
                      setConnectConsentChecked(false);
                      setInlineError(null);
                      setShowCreateAbhaCta(false);
                    }}
                    className="rounded-xl text-[11px] font-bold h-9"
                  >
                    Mobile Phone
                  </Button>
                  <Button
                    type="button"
                    disabled={loading}
                    variant={identifierType === "abha-address" ? "default" : "outline"}
                    onClick={() => {
                      setIdentifierType("abha-address");
                      setIdentifier("");
                      setConnectConsentChecked(false);
                      setInlineError(null);
                      setShowCreateAbhaCta(false);
                    }}
                    className="rounded-xl text-[11px] font-bold h-9"
                  >
                    ABHA Address
                  </Button>
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="identifier" className="text-xs font-bold text-slate-700">
                  {identifierType === "abha-number" && "ABHA Number *"}
                  {identifierType === "aadhaar" && "Aadhaar Number *"}
                  {identifierType === "mobile" && "Mobile Number *"}
                  {identifierType === "abha-address" && "ABHA Address *"}
                </Label>
                <div className="relative">
                  <Input
                    id="identifier"
                    disabled={loading}
                    type={identifierType === "aadhaar" && !showConnectAadhaar ? "password" : "text"}
                    inputMode={
                      identifierType === "abha-address" ? "text" : "numeric"
                    }
                    maxLength={
                      identifierType === "abha-number"
                        ? 17
                        : identifierType === "aadhaar"
                        ? 12
                        : identifierType === "mobile"
                        ? 10
                        : undefined
                    }
                    placeholder={
                      identifierType === "abha-number"
                        ? "e.g. 91-1234-5678-9012"
                        : identifierType === "aadhaar"
                        ? "Enter 12-digit Aadhaar ID"
                        : identifierType === "mobile"
                        ? "Enter 10-digit Mobile number"
                        : "e.g. name@sbx"
                    }
                    value={identifier}
                    onChange={(e) => {
                      let val = e.target.value;
                      if (identifierType === "abha-number") {
                        val = formatAbhaInput(val);
                      } else if (identifierType === "aadhaar") {
                        val = val.replace(/\D/g, "").slice(0, 12);
                      } else if (identifierType === "mobile") {
                        val = val.replace(/\D/g, "").slice(0, 10);
                      }
                      if (identifierType === "abha-address") {
                        setAddressLookup(null);
                        setConnectConsentChecked(false);
                      }
                      setIdentifier(val);
                      setInlineError(
                        identifierType === "aadhaar" && e.target.value && !/^\d{12}$/.test(e.target.value)
                          ? "Aadhaar Number is not valid"
                          : null
                      );
                      setShowCreateAbhaCta(false);
                    }}
                    className="rounded-xl border border-slate-200 text-sm text-center"
                  />
                  {identifierType === "aadhaar" && (
                    <button
                      type="button"
                      onClick={() => setShowConnectAadhaar((v) => !v)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                      aria-label={showConnectAadhaar ? "Hide Aadhaar" : "Show Aadhaar"}
                    >
                      {showConnectAadhaar ? (
                        <EyeOff className="h-4 w-4" />
                      ) : (
                        <Eye className="h-4 w-4" />
                      )}
                    </button>
                  )}
                </div>
              </div>

              {/* W3 & W4: OTP Channel Choice for ABHA Number and ABHA Address */}
              {(identifierType === "abha-number" || (identifierType === "abha-address" && !!availableAddressMethods?.length)) && (
                <div className="space-y-1.5">
                  <Label className="text-xs font-bold text-slate-700">Receive OTP Via *</Label>
                  <div className="grid grid-cols-2 gap-2">
                    {(identifierType === "abha-number" || availableAddressMethods?.includes("mobile")) && (
                    <Button
                      type="button"
                      disabled={loading}
                    variant={otpVia === "mobile" ? "default" : "outline"}
                      onClick={() => {
                        setOtpVia("mobile");
                        setConnectConsentChecked(false);
                        setInlineError(null);
                      }}
                      className="rounded-xl text-xs font-bold h-9"
                    >
                      Mobile OTP
                    </Button>
                    )}
                    {(identifierType === "abha-number" || availableAddressMethods?.includes("aadhaar")) && (
                    <Button
                      type="button"
                      disabled={loading}
                    variant={otpVia === "aadhaar" ? "default" : "outline"}
                      onClick={() => {
                        setOtpVia("aadhaar");
                        setStep("consent");
                        setConnectConsentChecked(false);
                        setInlineError(null);
                      }}
                      className="rounded-xl text-xs font-bold h-9"
                    >
                      Aadhaar OTP
                    </Button>
                    )}
                  </div>
                </div>
              )}

            </div>
          )}

          {/* STEP: CONNECT SELECT (W1 mobile-search list OR legacy selection) */}
          {step === "connect_select" && (
            <div className="space-y-3">
              <div className="max-h-48 overflow-y-auto space-y-2 p-1">
                {mobileAccounts.length > 0
                  ? mobileAccounts.map((acc) => {
                      const idxStr = String(acc.index);
                      const selected = selectedAccountIndex === idxStr;
                      return (
                        <button
                          type="button"
                          disabled={loading}
                          aria-pressed={selected}
                          key={`${idxStr}-${acc.abhaNumber}`}
                          onClick={() => {
                            setSelectedAccountIndex(idxStr);
                            setInlineError(null);
                          }}
                          className={`w-full text-left p-3 border rounded-xl cursor-pointer flex items-center justify-between text-xs transition-all ${
                            selected
                              ? "border-[#2563eb] bg-[#2563eb]/5"
                              : "border-slate-100 hover:border-slate-200"
                          }`}
                        >
                          <div>
                            <span className="font-extrabold text-slate-800 block text-sm">
                              {acc.name}
                            </span>
                            <span className="text-slate-400 block mt-0.5 font-mono">
                              ABHA: {formatAbhaDisplay(acc.abhaNumber)}
                              {acc.abhaAddress && <span className="block">{acc.abhaAddress}</span>}
                            </span>
                          </div>
                          {selected && <CheckCircle2 className="h-4.5 w-4.5 text-[#2563eb]" />}
                        </button>
                      );
                    })
                  : legacyAccounts.map((acc) => (
                      <div
                        key={acc.abhaNumber}
                        onClick={() => {
                          setSelectedAbhaNumber(acc.abhaNumber);
                          setInlineError(null);
                        }}
                        className={`w-full text-left p-3 border rounded-xl cursor-pointer flex items-center justify-between text-xs transition-all ${
                          selectedAbhaNumber === acc.abhaNumber
                            ? "border-[#2563eb] bg-[#2563eb]/5"
                            : "border-slate-100 hover:border-slate-200"
                        }`}
                      >
                        <div>
                          <span className="font-extrabold text-slate-800 block text-sm">
                            {acc.name}
                          </span>
                          <span className="text-slate-400 block mt-0.5 font-mono">
                            ABHA: {formatAbhaDisplay(acc.abhaNumber)}
                              {acc.abhaAddress && <span className="block">{acc.abhaAddress}</span>}
                          </span>
                        </div>
                        {selectedAbhaNumber === acc.abhaNumber && (
                          <CheckCircle2 className="h-4.5 w-4.5 text-[#2563eb]" />
                        )}
                      </div>
                    ))}
              </div>
            </div>
          )}

          {/* STEP: CONNECT OTP (W4, W6, W7) */}
          {step === "connect_otp" && (
            <div className="space-y-4 text-left">
              {otpChannelLabel && (
                <div className="flex justify-center">
                  <Badge className="bg-blue-50 text-[#2563eb] border border-blue-200 text-[10px] font-bold uppercase">
                    Channel: {otpChannelLabel} OTP
                  </Badge>
                </div>
              )}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <Label htmlFor="connect-otp" className="text-xs font-bold text-slate-700">
                    Enter 6-digit OTP *
                  </Label>
                  {renderResendButton(handleConnectResendOtp)}
                </div>
                <Input
                  id="connect-otp"
                  inputMode="numeric"
                  placeholder="6-digit OTP"
                  maxLength={6}
                  value={otp}
                  onChange={(e) => {
                    setOtp(e.target.value.replace(/\D/g, "").slice(0, 6));
                    setInlineError(null);
                  }}
                  className="rounded-xl border border-slate-200 tracking-widest text-center"
                />
              </div>
            </div>
          )}

          {/* STEP: 409 ALREADY LINKED COMPARISON SCREEN (W2) */}
          {step === "already_linked" && (
            <div className="space-y-3 text-left">
              <div className="p-3.5 rounded-2xl bg-amber-50/60 border border-amber-200 space-y-2 text-xs">
                <div className="flex justify-between">
                  <span className="text-slate-500 font-medium">ABHA Number:</span>
                  <span className="font-bold text-slate-800 font-mono">
                    {formatAbhaDisplay(alreadyLinkedInfo?.abhaNumberMasked) || "Masked ABHA"}
                  </span>
                </div>
                <div className="border-t border-amber-200/60 pt-2 space-y-1">
                  <span className="text-[10px] font-bold uppercase text-slate-400 block">
                    Current Profile
                  </span>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Name:</span>
                    <span className="font-bold text-slate-800">{profileName}</span>
                  </div>
                  {profileGender && (
                    <div className="flex justify-between">
                      <span className="text-slate-500">Gender:</span>
                      <span className="font-bold text-slate-800 capitalize">{profileGender}</span>
                    </div>
                  )}
                  {profileYob && (
                    <div className="flex justify-between">
                      <span className="text-slate-500">Year of Birth:</span>
                      <span className="font-bold text-slate-800">{profileYob}</span>
                    </div>
                  )}
                </div>
              </div>

              {alreadyLinkedInfo?.existingPatientCode ? (
                <div className="p-3 rounded-xl bg-blue-50/60 border border-blue-100 text-xs flex items-center justify-between">
                  <div>
                    <span className="text-slate-500 block text-[10px]">Linked Patient Code</span>
                    <span className="font-extrabold text-slate-800 font-mono">
                      {alreadyLinkedInfo.existingPatientCode}
                    </span>
                  </div>
                  {onSwitchProfileByCode && (
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => {
                        onSwitchProfileByCode(alreadyLinkedInfo.existingPatientCode!);
                        handleOpenChangeInternal(false);
                      }}
                      className="bg-[#2563eb] hover:bg-[#2563eb]/90 text-white font-bold rounded-xl text-xs h-8 gap-1.5"
                    >
                      <UserCheck className="h-3.5 w-3.5" />
                      Use that patient
                    </Button>
                  )}
                </div>
              ) : (
                <p className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-xl p-3 font-medium">
                  This ABHA is already linked to another patient.
                </p>
              )}
            </div>
          )}
        </div>

        <DialogFooter className="pt-2 border-t border-slate-50 gap-2 flex flex-col-reverse sm:flex-row sm:justify-end sm:space-x-2">
          {step === "create_success" ? (
            <>
              <Button
                type="button"
                variant="outline"
                onClick={() => handleOpenChangeInternal(false)}
                className="rounded-xl border-slate-200 font-bold w-full sm:w-auto"
              >
                Done
              </Button>
              {onOpenCard && (
                <Button
                  type="button"
                  onClick={() => {
                    handleOpenChangeInternal(false);
                    onOpenCard();
                  }}
                  className="bg-[#2563eb] hover:bg-[#2563eb]/90 text-white font-bold rounded-xl w-full sm:w-auto"
                >
                  View & Download Card
                </Button>
              )}
            </>
          ) : (
            <Button
              type="button"
              variant="outline"
              disabled={loading}
              onClick={() => handleOpenChangeInternal(false)}
              className="rounded-xl border-slate-200 font-bold w-full sm:w-auto"
            >
              {["already_linked", "verified_profile", "update_mobile", "update_mobile_otp"].includes(step) ? "Close" : "Continue without ABHA"}
            </Button>
          )}

          {step === "verified_profile" && (
            <Button type="button" disabled={loading} onClick={saveVerifiedContact}>Save contact details</Button>
          )}
          {step === "update_mobile" && (
            <>
              <Button type="button" variant="outline" disabled={loading}
                onClick={() => finishVerification({ profile: verifiedProfile })}>No</Button>
              <Button type="button" disabled={loading || newAbhaMobile.length !== 10}
                onClick={sendMobileUpdateOtp}>Yes, send OTP</Button>
            </>
          )}
          {step === "update_mobile_otp" && (
            <Button type="button" disabled={loading || otp.length !== 6}
              onClick={confirmMobileUpdate}>Verify and update mobile</Button>
          )}

          {step === "choice" && (
            <Button
              type="button"
              onClick={() => {
                if (choice === "create") setConsentChecked(false);
                setStep(choice === "create" ? "consent" : "connect_input");
              }}
              className="bg-[#2563eb] hover:bg-[#2563eb]/90 text-white font-bold rounded-xl w-full sm:w-auto"
            >
              Next
            </Button>
          )}

          {step === "create_input" && (
            <Button
              type="button"
              disabled={loading}
              onClick={handleCreateRequestOtp}
              className="bg-[#2563eb] hover:bg-[#2563eb]/90 text-white font-bold rounded-xl flex items-center justify-center gap-1.5 w-full sm:w-auto"
            >
              {loading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Request OTP
            </Button>
          )}

          {step === "create_otp" && (
            <Button
              type="button"
              disabled={loading || otp.length !== 6}
              onClick={handleCreateVerify}
              className="bg-[#2563eb] hover:bg-[#2563eb]/90 text-white font-bold rounded-xl flex items-center justify-center gap-1.5 w-full sm:w-auto"
            >
              {loading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Verify & Continue
            </Button>
          )}

          {step === "create_mobile_request" && (
            <Button type="button" disabled={loading} onClick={() => sendCommunicationOtp(txnId)}>
              Send mobile OTP
            </Button>
          )}

          {step === "create_mobile_otp" && (
            <Button
              type="button"
              disabled={loading || otp.length !== 6}
              onClick={handleCreateMobileVerify}
              className="bg-[#2563eb] hover:bg-[#2563eb]/90 text-white font-bold rounded-xl flex items-center justify-center gap-1.5 w-full sm:w-auto"
            >
              {loading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Verify Mobile OTP
            </Button>
          )}

          {(step === "create_address" || step === "address_taken") && createdAbhaAddress && (
            <Button type="button" variant="outline" disabled={loading} onClick={() => {
              finishVerification(verifiedDetails);
            }}>
              Use existing address
            </Button>
          )}
          {step === "address_taken" && (
            <Button type="button" onClick={() => {
              setAbhaAddressInput("");
              setStep("create_address");
            }}>
              Create a new address
            </Button>
          )}

          {step === "create_address" && (
            <Button
              type="button"
              disabled={loading || !validAddress}
              onClick={handleSetAbhaAddress}
              className="bg-[#2563eb] hover:bg-[#2563eb]/90 text-white font-bold rounded-xl flex items-center justify-center gap-1.5 w-full sm:w-auto"
            >
              {loading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Set ABHA Address
            </Button>
          )}

          {step === "connect_input" && (
            <Button
              type="button"
              disabled={loading || (identifierType === "abha-address" && availableAddressMethods?.length === 0) || (identifierType === "abha-number" && identifier.replace(/\D/g, "").length !== 14)}
              onClick={handleConnectSubmitInput}
              className="bg-[#2563eb] hover:bg-[#2563eb]/90 text-white font-bold rounded-xl flex items-center justify-center gap-1.5 w-full sm:w-auto"
            >
              {loading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {identifierType === "mobile" || (identifierType === "abha-address" && !availableAddressMethods) ? "Search ABHA" : "Request OTP"}
            </Button>
          )}

          {step === "connect_select" && (
            <Button
              type="button"
              disabled={loading}
              onClick={
                mobileAccounts.length > 0
                  ? handleMobileAccountPickRequestOtp
                  : handleLegacyConnectSelect
              }
              className="bg-[#2563eb] hover:bg-[#2563eb]/90 text-white font-bold rounded-xl flex items-center justify-center gap-1.5 w-full sm:w-auto"
            >
              {loading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {mobileAccounts.length > 0 ? "Send OTP" : "Link Account"}
            </Button>
          )}

          {step === "connect_otp" && (
            <Button
              type="button"
              disabled={loading || otp.length !== 6}
              onClick={handleConnectVerify}
              className="bg-[#2563eb] hover:bg-[#2563eb]/90 text-white font-bold rounded-xl flex items-center justify-center gap-1.5 w-full sm:w-auto"
            >
              {loading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Verify & Link
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
