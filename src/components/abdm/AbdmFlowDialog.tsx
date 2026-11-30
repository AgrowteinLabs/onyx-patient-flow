import React, { useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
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
  onSwitchProfileByCode?: (patientCode: string) => void;
  onOpenCard?: () => void;
}

type FlowStep =
  | "choice"
  | "create_input"
  | "create_otp"
  | "create_mobile_otp"
  | "create_address"
  | "create_success"
  | "connect_input"
  | "connect_select"
  | "connect_otp"
  | "already_linked";

const AADHAAR_CONSENT_TEXT =
  "I hereby authorize Onyx Health+ to verify my Aadhaar credentials through UIDAI for the purpose of creating and linking my ABHA (Ayushman Bharat Health Account) under the Ayushman Bharat Digital Mission (ABDM). I understand that this information will not be saved or reused for any other purpose.";

export const AbdmFlowDialog: React.FC<AbdmFlowDialogProps> = ({
  isOpen,
  onOpenChange,
  profileId,
  profileName,
  profileGender,
  profileDob,
  onSuccess,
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

  // Connect Flow state
  const [identifierType, setIdentifierType] = useState<
    "abha-number" | "aadhaar" | "mobile" | "abha-address"
  >("abha-number");
  const [identifier, setIdentifier] = useState("");
  const [showConnectAadhaar, setShowConnectAadhaar] = useState(false);
  const [connectConsentChecked, setConnectConsentChecked] = useState(false);
  const [otpVia, setOtpVia] = useState<OtpChannel>("mobile");
  const [otpChannelLabel, setOtpChannelLabel] = useState<string>("");

  // Mobile-search / selection state (W1)
  const [searchTxnId, setSearchTxnId] = useState("");
  const [mobileAccounts, setMobileAccounts] = useState<MobileSearchAccount[]>([]);
  const [selectedAccountIndex, setSelectedAccountIndex] = useState<string>("");
  const [legacyAccounts, setLegacyAccounts] = useState<
    Array<{ abhaNumber: string; name: string; abhaStatus: string }>
  >([]);
  const [selectedAbhaNumber, setSelectedAbhaNumber] = useState("");

  // 409 Already Linked Comparison state (W2)
  const [alreadyLinkedInfo, setAlreadyLinkedInfo] = useState<AbdmAlreadyLinkedData | null>(null);

  const resetState = () => {
    setStep("choice");
    setTxnId("");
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
      resetState();
    }
    onOpenChange(open);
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
    setInlineError(formatAbdmErrorMessage(abdmErr, customMessage));
  };

  const switchToCreateFlow = () => {
    setInlineError(null);
    setShowCreateAbhaCta(false);
    setOtp("");
    otpTimer.reset();
    setChoice("create");
    setStep("create_input");
  };

  const loadAddressSuggestionsAndProceed = async (activeTxnId: string) => {
    try {
      const res = await getAddressSuggestions(profileId, activeTxnId);
      setTxnId(res.txnId || activeTxnId);
      setAddressSuggestions(res.suggestions || []);
      if (res.suggestions && res.suggestions.length > 0) {
        setAbhaAddressInput(res.suggestions[0]);
      }
      setStep("create_address");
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
      setInlineError("You must agree to the consent terms to proceed.");
      return;
    }

    setLoading(true);
    setInlineError(null);
    try {
      const res = await createRequestOtp(profileId, aadhaar);
      setTxnId(res.txnId);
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
      if (handleAlreadyLinked409 as never) {
        // noop, handled in catch
      }

      const nextTxnId = res.txnId || txnId;
      setTxnId(nextTxnId);
      setCreatedAbhaNumber(res.abhaNumber || "");
      setCreatedAbhaAddress(res.abhaAddress || "");

      // If Aadhaar already had an ABHA, it is linked immediately
      if (res.alreadyExisted || res.isNew === false) {
        onSuccess();
        setStep("create_success");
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
        const mobRes = await createMobileRequestOtp(profileId, nextTxnId, communicationMobile);
        setTxnId(mobRes.txnId);
        setOtp("");
        otpTimer.reset();
        otpTimer.start();
        setStep("create_mobile_otp");
        return;
      }

      // Same mobile (CRT_ABHA_108): proceed directly to ABHA address step (CRT_ABHA_112)
      await loadAddressSuggestionsAndProceed(nextTxnId);
    } catch (err: any) {
      const abdmErr = err as AbdmError;
      if (handleAlreadyLinked409(abdmErr)) return;

      setOtp("");
      if (abdmErr.httpStatus === 422) {
        setInlineError(abdmErr.error || "Invalid OTP. Please enter a valid OTP.");
      } else if (
        abdmErr.httpStatus === 400 &&
        (abdmErr.code === "ABDM-1017" || abdmErr.code === "OTP_FAILED")
      ) {
        setInlineError("Aadhaar OTP session has expired. Please click 'Resend OTP' to send a new code.");
      } else {
        handleAbdmError(err, "Verification failed.");
      }
    } finally {
      setLoading(false);
    }
  };

  const handleCreateResendOtp = async () => {
    if (!otpTimer.canResend) return;
    setLoading(true);
    setInlineError(null);
    try {
      const res = await createRequestOtp(profileId, aadhaar);
      setTxnId(res.txnId);
      setOtp("");
      otpTimer.recordResend();
      toast({
        title: "OTP Resent",
        description: "A fresh OTP has been sent to your Aadhaar-linked mobile.",
      });
    } catch (err) {
      handleAbdmError(err, "Failed to resend OTP.");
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
      const res = await createMobileRequestOtp(profileId, txnId, communicationMobile);
      setTxnId(res.txnId);
      setOtp("");
      otpTimer.recordResend();
      toast({
        title: "OTP Resent",
        description: `A fresh OTP has been sent to ${communicationMobile}.`,
      });
    } catch (err) {
      handleAbdmError(err, "Failed to resend mobile OTP.");
    } finally {
      setLoading(false);
    }
  };

  const handleSetAbhaAddress = async () => {
    const trimmed = abhaAddressInput.trim();
    if (!trimmed) {
      setInlineError("Please select or enter an ABHA address.");
      return;
    }

    setLoading(true);
    setInlineError(null);
    try {
      const res = await setAbhaAddressApi(profileId, txnId, trimmed);
      setCreatedAbhaAddress(res.abhaAddress || trimmed);
      onSuccess();
      setStep("create_success");
    } catch (err: any) {
      const abdmErr = err as AbdmError;
      if (handleAlreadyLinked409(abdmErr)) return;
      handleAbdmError(err, "Could not set ABHA address. Please try another.");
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
      if (!connectConsentChecked) {
        setInlineError("You must agree to the consent terms to proceed.");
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
        setSearchTxnId(searchRes.txnId);
        setMobileAccounts(searchRes.accounts);
        setSelectedAccountIndex(String(searchRes.accounts[0].index));
        setLegacyAccounts([]);
        setStep("connect_select");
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
          abdmErr.httpStatus === 404 ||
          (abdmErr.error || "").toLowerCase().includes("not found"))
      ) {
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
      setTxnId(res.txnId);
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
        onSuccess();
        handleOpenChangeInternal(false);
      } else {
        throw new Error("No linked ABHA returned.");
      }
    } catch (err: any) {
      const abdmErr = err as AbdmError;
      if (handleAlreadyLinked409(abdmErr)) return;

      setOtp("");
      if (abdmErr.httpStatus === 422) {
        setInlineError(abdmErr.error || "Invalid OTP. Please enter a valid OTP.");
      } else if (
        abdmErr.httpStatus === 400 &&
        (abdmErr.code === "OTP_FAILED" || abdmErr.code === "ABDM-1017")
      ) {
        setInlineError("OTP has expired. Please click 'Resend OTP' to request a new code.");
      } else if (abdmErr.httpStatus === 409 && abdmErr.code === "NO_ACTIVE_ABHA") {
        setInlineError("No active ABHA accounts were found for this number.");
        setShowCreateAbhaCta(true);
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
      const res =
        identifierType === "mobile"
          ? await connectRequestOtp(profileId, "mobile-index", selectedAccountIndex, {
              txnId: searchTxnId,
            })
          : await connectRequestOtp(
              profileId,
              identifierType as ConnectIdentifierType,
              identifier.trim(),
              identifierType === "abha-number" || identifierType === "abha-address"
                ? { otpVia }
                : undefined
            );
      setTxnId(res.txnId);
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
      onSuccess();
      handleOpenChangeInternal(false);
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
    <div className="flex items-center gap-2">
      {otpTimer.hasReachedLimit ? (
        <span className="text-[10px] font-semibold text-rose-600">
          Maximum OTP resend attempts reached. Please try again later.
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
      <DialogContent className="sm:max-w-md rounded-[24px] p-6 border-none shadow-2xl overflow-hidden bg-white/95 backdrop-blur-md">
        <DialogHeader className="relative">
          {step !== "choice" && step !== "create_success" && (
            <Button
              variant="ghost"
              size="icon"
              onClick={() => {
                setInlineError(null);
                setShowCreateAbhaCta(false);
                if (step === "create_input" || step === "connect_input") setStep("choice");
                if (step === "create_otp") setStep("create_input");
                if (step === "create_mobile_otp") setStep("create_otp");
                if (step === "create_address") setStep("create_otp");
                if (step === "connect_select") setStep("connect_input");
                if (step === "connect_otp") {
                  setStep(mobileAccounts.length > 0 || legacyAccounts.length > 0 ? "connect_select" : "connect_input");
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
            {step === "choice" && "Link ABHA ID"}
            {step === "create_input" && "Create a new ABHA"}
            {step === "create_otp" && "Verify Aadhaar OTP"}
            {step === "create_mobile_otp" && "Verify Communication Mobile"}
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
              `Enter the 6-digit OTP sent to your communication mobile (${communicationMobile}).`}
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
                      setAadhaar(e.target.value.replace(/\D/g, "").slice(0, 12));
                      setInlineError(null);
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

              <div className="flex items-start gap-3 p-3 bg-slate-50 border border-slate-100 rounded-xl">
                <Checkbox
                  id="consent"
                  checked={consentChecked}
                  onCheckedChange={(checked) => {
                    setConsentChecked(checked === true);
                    setInlineError(null);
                  }}
                  className="mt-0.5"
                />
                <label
                  htmlFor="consent"
                  className="text-[10px] text-slate-500 leading-normal select-none cursor-pointer"
                >
                  {AADHAAR_CONSENT_TEXT}
                </label>
              </div>
            </div>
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
                <p className="text-[10px] text-slate-400 leading-normal">
                  Rules: 8–18 characters, alphanumeric with dot (.) or underscore (_), cannot start or end with a dot or underscore.
                </p>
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
                    variant={identifierType === "abha-number" ? "default" : "outline"}
                    onClick={() => {
                      setIdentifierType("abha-number");
                      setIdentifier("");
                      setInlineError(null);
                      setShowCreateAbhaCta(false);
                    }}
                    className="rounded-xl text-[11px] font-bold h-9"
                  >
                    ABHA Number
                  </Button>
                  <Button
                    type="button"
                    variant={identifierType === "aadhaar" ? "default" : "outline"}
                    onClick={() => {
                      setIdentifierType("aadhaar");
                      setIdentifier("");
                      setInlineError(null);
                      setShowCreateAbhaCta(false);
                    }}
                    className="rounded-xl text-[11px] font-bold h-9"
                  >
                    Aadhaar ID
                  </Button>
                  <Button
                    type="button"
                    variant={identifierType === "mobile" ? "default" : "outline"}
                    onClick={() => {
                      setIdentifierType("mobile");
                      setIdentifier("");
                      setInlineError(null);
                      setShowCreateAbhaCta(false);
                    }}
                    className="rounded-xl text-[11px] font-bold h-9"
                  >
                    Mobile Phone
                  </Button>
                  <Button
                    type="button"
                    variant={identifierType === "abha-address" ? "default" : "outline"}
                    onClick={() => {
                      setIdentifierType("abha-address");
                      setIdentifier("");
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
                      setIdentifier(val);
                      setInlineError(null);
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
              {(identifierType === "abha-number" || identifierType === "abha-address") && (
                <div className="space-y-1.5">
                  <Label className="text-xs font-bold text-slate-700">Receive OTP Via *</Label>
                  <div className="grid grid-cols-2 gap-2">
                    <Button
                      type="button"
                      variant={otpVia === "mobile" ? "default" : "outline"}
                      onClick={() => setOtpVia("mobile")}
                      className="rounded-xl text-xs font-bold h-9"
                    >
                      Mobile OTP
                    </Button>
                    <Button
                      type="button"
                      variant={otpVia === "aadhaar" ? "default" : "outline"}
                      onClick={() => setOtpVia("aadhaar")}
                      className="rounded-xl text-xs font-bold h-9"
                    >
                      Aadhaar OTP
                    </Button>
                  </div>
                </div>
              )}

              {/* W7: Consent checkbox before Aadhaar login (VRFY_ABHA_401) */}
              {identifierType === "aadhaar" && (
                <div className="flex items-start gap-3 p-3 bg-slate-50 border border-slate-100 rounded-xl">
                  <Checkbox
                    id="connect-consent"
                    checked={connectConsentChecked}
                    onCheckedChange={(checked) => {
                      setConnectConsentChecked(checked === true);
                      setInlineError(null);
                    }}
                    className="mt-0.5"
                  />
                  <label
                    htmlFor="connect-consent"
                    className="text-[10px] text-slate-500 leading-normal select-none cursor-pointer"
                  >
                    {AADHAAR_CONSENT_TEXT}
                  </label>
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
                        <div
                          key={`${idxStr}-${acc.abhaNumber}`}
                          onClick={() => {
                            setSelectedAccountIndex(idxStr);
                            setInlineError(null);
                          }}
                          className={`p-3 border rounded-xl cursor-pointer flex items-center justify-between text-xs transition-all ${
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
                            </span>
                          </div>
                          {selected && <CheckCircle2 className="h-4.5 w-4.5 text-[#2563eb]" />}
                        </div>
                      );
                    })
                  : legacyAccounts.map((acc) => (
                      <div
                        key={acc.abhaNumber}
                        onClick={() => {
                          setSelectedAbhaNumber(acc.abhaNumber);
                          setInlineError(null);
                        }}
                        className={`p-3 border rounded-xl cursor-pointer flex items-center justify-between text-xs transition-all ${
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
              {step === "already_linked" ? "Close" : "Continue without ABHA"}
            </Button>
          )}

          {step === "choice" && (
            <Button
              type="button"
              onClick={() => setStep(choice === "create" ? "create_input" : "connect_input")}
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
              disabled={loading}
              onClick={handleCreateVerify}
              className="bg-[#2563eb] hover:bg-[#2563eb]/90 text-white font-bold rounded-xl flex items-center justify-center gap-1.5 w-full sm:w-auto"
            >
              {loading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Verify & Continue
            </Button>
          )}

          {step === "create_mobile_otp" && (
            <Button
              type="button"
              disabled={loading}
              onClick={handleCreateMobileVerify}
              className="bg-[#2563eb] hover:bg-[#2563eb]/90 text-white font-bold rounded-xl flex items-center justify-center gap-1.5 w-full sm:w-auto"
            >
              {loading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Verify Mobile OTP
            </Button>
          )}

          {step === "create_address" && (
            <Button
              type="button"
              disabled={loading}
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
              disabled={loading}
              onClick={handleConnectSubmitInput}
              className="bg-[#2563eb] hover:bg-[#2563eb]/90 text-white font-bold rounded-xl flex items-center justify-center gap-1.5 w-full sm:w-auto"
            >
              {loading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {identifierType === "mobile" ? "Search ABHA" : "Request OTP"}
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
              disabled={loading}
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
