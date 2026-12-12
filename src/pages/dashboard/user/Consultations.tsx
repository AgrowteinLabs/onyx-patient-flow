import React, { useEffect, useState, useRef, memo } from "react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { listSessions, Session } from "@/services/session.service";
import { listBookings, createBooking, confirmBooking, getPrescription, Booking } from "@/services/booking.service";
import { listDoctors, getDoctorAvailability, Doctor, DoctorSlot } from "@/services/doctor.service";
import { listReportsByProfile } from "@/services/report.service";
import { apiRequest } from "@/lib/api-request";
import { 
  Video, 
  VideoOff, 
  Mic, 
  MicOff, 
  PhoneOff, 
  Clock, 
  User, 
  Calendar, 
  RefreshCcw, 
  AlertCircle, 
  Paperclip,
  CheckCircle2,
  Tv,
  Zap,
  PhoneCall,
  ShieldCheck,
  FileText,
  Lock,
  Camera,
  Sliders,
  Pill,
  Printer,
  ChevronLeft,
  ChevronRight,
  Stethoscope,
  Sparkles,
  Maximize2,
  Minimize2,
  SplitSquareVertical
} from "lucide-react";
import AgoraRTC, { IAgoraRTCClient, ICameraVideoTrack, IMicrophoneAudioTrack } from "agora-rtc-sdk-ng";
import { useSearchParams, useNavigate } from "react-router-dom";
import { presenceService } from "@/services/presence.service";
import { getBookingLifecycle } from "@/utils/booking-lifecycle";
import { DevicePermissionsModal } from "@/components/shared/DevicePermissionsModal";
import { openPatientPrescriptionPdf } from "@/utils/prescriptionPdf";

const loadRazorpayScript = () => {
  return new Promise((resolve) => {
    if ((window as any).Razorpay) {
      resolve(true);
      return;
    }
    const existingScript = document.querySelector('script[src="https://checkout.razorpay.com/v1/checkout.js"]');
    if (existingScript) {
      existingScript.addEventListener("load", () => resolve(true));
      existingScript.addEventListener("error", () => resolve(false));
      return;
    }
    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.async = true;
    script.onload = () => resolve(true);
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
};

const CallTimerBadge = memo(({ active }: { active: boolean }) => {
  const [elapsed, setElapsed] = useState(0);

  useEffect(() => {
    if (!active) {
      setElapsed(0);
      return;
    }
    const timer = setInterval(() => {
      setElapsed((prev) => prev + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [active]);

  const mins = Math.floor(elapsed / 60).toString().padStart(2, "0");
  const secs = (elapsed % 60).toString().padStart(2, "0");

  return (
    <div className="text-xs font-bold bg-white/10 px-3 py-1 rounded-full border border-white/5 font-mono">
      {mins}:{secs}
    </div>
  );
});

const Consultations = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const paramBookingId = searchParams.get("bookingId");
  const autoJoin = searchParams.get("autoJoin") === "true";
  const paramReportId = searchParams.get("reportId") || localStorage.getItem("currentReportId");
  const { toast } = useToast();
  const [sessions, setSessions] = useState<Session[]>([]);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [pastBookings, setPastBookings] = useState<Booking[]>([]);
  const [nextBooking, setNextBooking] = useState<Booking | null>(null);
  const [liveBookings, setLiveBookings] = useState<Booking[]>([]);
  const [bookingLoadError, setBookingLoadError] = useState("");
  const [loading, setLoading] = useState(true);

  // Instant Direct Consultation state (No Appointment Needed)
  const [doctors, setDoctors] = useState<Doctor[]>([]);
  const [availableReports, setAvailableReports] = useState<any[]>([]);
  const [openInstantModal, setOpenInstantModal] = useState(false);
  const [instantDoctor, setInstantDoctor] = useState<Doctor | null>(null);
  const [instantReportScope, setInstantReportScope] = useState<"all" | "selected" | "none">("all");
  const [instantSelectedReportIds, setInstantSelectedReportIds] = useState<string[]>(() => {
    return paramReportId ? [paramReportId] : [];
  });
  const [instantConsentGranted, setInstantConsentGranted] = useState(true);
  const [instantCallStarting, setInstantCallStarting] = useState(false);

  // Video Consultation states
  const [inVideoCall, setInVideoCall] = useState(false);
  const [videoToken, setVideoToken] = useState("");
  const [micActive, setMicActive] = useState(true);
  const [cameraActive, setCameraActive] = useState(true);
  const [permissionModalOpen, setPermissionModalOpen] = useState(false);
  const [callViewMode, setCallViewMode] = useState<"split" | "large">("split");
  const [isCallFullscreen, setIsCallFullscreen] = useState(false);
  const videoStageRef = useRef<HTMLDivElement | null>(null);

  const toggleCallFullscreen = () => {
    if (!videoStageRef.current) return;
    if (!document.fullscreenElement) {
      videoStageRef.current.requestFullscreen().catch(() => {});
      setIsCallFullscreen(true);
    } else {
      document.exitFullscreen().catch(() => {});
      setIsCallFullscreen(false);
    }
  };

  useEffect(() => {
    const handleFsChange = () => {
      setIsCallFullscreen(!!document.fullscreenElement);
    };
    document.addEventListener("fullscreenchange", handleFsChange);
    return () => document.removeEventListener("fullscreenchange", handleFsChange);
  }, []);

  // Agora RTC states & refs (Option 1: 100% Pure Agora RTC)
  const clientRef = useRef<IAgoraRTCClient | null>(null);
  const localAudioRef = useRef<IMicrophoneAudioTrack | null>(null);
  const localVideoRef = useRef<ICameraVideoTrack | null>(null);
  const [remoteUserConnected, setRemoteUserConnected] = useState(false);
  const [remoteVideoTrackActive, setRemoteVideoTrackActive] = useState(false);
  const [isRealCall, setIsRealCall] = useState(false);
  const handleJoinCallRef = useRef<(booking?: Booking | null) => Promise<void>>();
  const joinInFlightRef = useRef(false);
  const activeBookingIdRef = useRef("");
  const waitingDetailsRef = useRef<Booking | null>(null);
  const [callBooking, setCallBooking] = useState<Booking | null>(null);
  const waitingBookingIdRef = useRef("");
  const [waitingBookingId, setWaitingBookingId] = useState("");
  const [joiningCall, setJoiningCall] = useState(false);
  const [callFailure, setCallFailure] = useState<{ booking: Booking; message: string }>();
  const [completedVisitId, setCompletedVisitId] = useState("");
  const autoJoinBookingRef = useRef("");
  const handleConsultationCompletedRef = useRef<any>(null);
  const durationTimerRef = useRef<any>(null);

  // Consultation Detail Modal
  const [selectedSession, setSelectedSession] = useState<Session | null>(null);
  const [openDetailDialog, setOpenDetailDialog] = useState(false);

  // Pagination & Consultation Logs State
  const [logsPage, setLogsPage] = useState(1);
  const logsPerPage = 4;
  const [timelinePage, setTimelinePage] = useState(1);
  const timelinePerPage = 4;
  const [openingRxId, setOpeningRxId] = useState<string | null>(null);

  // Doctor In-Consultation Notes Dialog state
  const [selectedBookingForNotes, setSelectedBookingForNotes] = useState<Booking | null>(null);
  const [notesLoading, setNotesLoading] = useState(false);
  const [bookingNotesData, setBookingNotesData] = useState<{
    notes: string;
    diagnosis: string;
    medications: any[];
    prescriptionObj: any | null;
  } | null>(null);

  const handleDirectOpenPrescription = async (booking: Booking) => {
    const bId = booking._id || booking.id;
    if (!bId) {
      toast({ title: "Prescription Not Found", description: "Invalid consultation identifier.", variant: "destructive" });
      return;
    }

    setOpeningRxId(bId);
    try {
      let rxData: any = null;
      try {
        const res: any = await getPrescription(bId, { silent: true });
        rxData = res?.prescription || res?.data || res;
      } catch {
        // Fallback to local cache
      }

      if (!rxData || (!rxData.medications?.length && !rxData.medicines?.length && !rxData.diagnosis)) {
        try {
          const saved = localStorage.getItem("onyx_doctor_prescriptions");
          if (saved) {
            const list = JSON.parse(saved);
            if (Array.isArray(list)) {
              const found = list.find((lp: any) => lp && (lp.bookingId === bId || lp.id === bId));
              if (found) {
                rxData = {
                  id: found.id || `rx-${bId}`,
                  bookingId: bId,
                  doctorName: found.doctorName || booking.doctorId?.name || "Consulting Specialist",
                  doctorSpecialty: booking.doctorId?.specialty || "Telehealth Specialist",
                  diagnosis: found.notes?.includes("Diagnosis:") ? found.notes.split("Diagnosis:")[1].split(".")[0].trim() : "Telehealth Evaluation",
                  clinicalNotes: found.notes || "",
                  medications: Array.isArray(found.medications) ? found.medications : [{ name: "Prescribed Medicine", dosage: "Standard", frequency: "As directed", duration: "Course" }],
                  date: found.issuedDate || new Date().toISOString(),
                };
              }
            }
          }
        } catch { /* ignore */ }
      }

      if (rxData && (rxData.medications?.length > 0 || rxData.medicines?.length > 0 || rxData.diagnosis || rxData.clinicalNotes)) {
        toast({
          title: "Preparing Official Prescription PDF",
          description: `Opening printable PDF for Dr. ${rxData.doctorDigitalSignature?.doctorName || rxData.doctorName || booking.doctorId?.name || "Doctor"}...`
        });
        await openPatientPrescriptionPdf({
          ...rxData,
          profileId: typeof booking.profileId === "string" ? booking.profileId : booking.profileId?._id || booking.profileId?.id,
          doctorName: rxData.doctorDigitalSignature?.doctorName || rxData.doctorName || booking.doctorId?.name || "Consulting Doctor",
          doctorSpecialty: booking.doctorId?.specialty || rxData.doctorSpecialty || "General Medicine",
          bookingId: bId,
          date: rxData.date || rxData.createdAt || booking.slotDate || new Date().toISOString(),
        }, true);
      } else {
        toast({
          title: "No Prescription Issued",
          description: "Your consulting doctor did not issue a digital prescription for this visit.",
        });
      }
    } catch (err) {
      console.error("Prescription fetch error:", err);
      toast({
        title: "Unable to retrieve prescription",
        description: "Please check the Prescriptions section in your sidebar menu.",
        variant: "destructive"
      });
    } finally {
      setOpeningRxId(null);
    }
  };

  const handleViewDoctorNotes = async (b: Booking) => {
    setSelectedBookingForNotes(b);
    setNotesLoading(true);
    setBookingNotesData(null);

    const bId = b._id || b.id;
    let notes = b.notes || b.consultationNotes || b.clinicalNotes || b.doctorNotes || "";
    let diagnosis = b.diagnosis || "";
    let medications: any[] = [];
    let prescriptionObj: any = null;

    try {
      if (bId) {
        try {
          const res: any = await getPrescription(bId, { silent: true });
          const rxData = res?.prescription || res?.data || res;
          if (rxData) {
            prescriptionObj = rxData;
            if (!diagnosis && rxData.diagnosis) diagnosis = rxData.diagnosis;
            if (!notes) notes = rxData.clinicalNotes || rxData.instructions || rxData.notes || "";
            if (Array.isArray(rxData.medications)) medications = rxData.medications;
            else if (Array.isArray(rxData.medicines)) medications = rxData.medicines;
          }
        } catch { /* silent */ }
      }

      if (!prescriptionObj && bId) {
        try {
          const saved = localStorage.getItem("onyx_doctor_prescriptions");
          if (saved) {
            const list = JSON.parse(saved);
            if (Array.isArray(list)) {
              const found = list.find((lp: any) => lp && (lp.bookingId === bId || lp.id === bId));
              if (found) {
                prescriptionObj = found;
                if (!diagnosis && found.notes?.includes("Diagnosis:")) {
                  diagnosis = found.notes.split("Diagnosis:")[1].split(".")[0].trim();
                }
                if (!notes) notes = found.notes || "";
                if (Array.isArray(found.medications)) medications = found.medications;
              }
            }
          }
        } catch { /* silent */ }
      }
    } catch (err) {
      console.error("Failed to load doctor consultation notes:", err);
    } finally {
      setBookingNotesData({
        notes: notes || "Doctor completed the clinical consultation. No supplementary follow-up notes were recorded for this session.",
        diagnosis,
        medications,
        prescriptionObj,
      });
      setNotesLoading(false);
    }
  };

  const paramDoctorId = searchParams.get("doctorId");
  const directConsult = searchParams.get("direct") === "true";

  const loadData = async () => {
    try {
      setLoading(true);
      setBookingLoadError("");
      const [sessionsData, bookingsList, doctorsList] = await Promise.all([
        listSessions("Completed").catch(() => []),
        listBookings(),
        listDoctors().catch(() => [])
      ]);
      
      const sessionsArr = Array.isArray(sessionsData) ? sessionsData : [];
      setSessions(sessionsArr);

      const docs = doctorsList || [];
      setDoctors(docs);
      if (paramDoctorId) {
        const found = docs.find(d => (d._id || d.id) === paramDoctorId);
        if (found) {
          setInstantDoctor(found);
          if (directConsult) {
            setOpenInstantModal(true);
          }
        } else if (docs.length > 0) {
          setInstantDoctor(docs[0]);
        }
      } else if (docs.length > 0) {
        setInstantDoctor(prev => prev || docs[0]);
      }
      
      const storedProfileId = localStorage.getItem("selectedProfileId");
      if (storedProfileId) {
        listReportsByProfile(storedProfileId).then((reps) => {
          setAvailableReports(Array.isArray(reps) ? reps : []);
        }).catch(() => {});
      }

      const bookingsArr = Array.isArray(bookingsList) ? bookingsList : [];
      const activeVisits = bookingsArr.filter((booking) =>
        !!(booking?._id || booking?.id) && booking.status?.trim().toLowerCase() === "in_consultation"
      );
      setLiveBookings(activeVisits);
      const profileBookings = bookingsArr.filter(
        b => { if (!b) return false; const pId = typeof b.profileId === "string" ? b.profileId : b.profileId?._id || b.profileId?.id; return pId === storedProfileId || !pId; }
      );

      // Filter upcoming vs past based on true lifecycle
      const upcoming = profileBookings.filter(b => {
        const lifecycle = getBookingLifecycle(b);
        return !lifecycle.isPast;
      });
      
      upcoming.sort((a, b) => {
        const timeA = new Date(a.slot || a.slotDate || 0).getTime();
        const timeB = new Date(b.slot || b.slotDate || 0).getTime();
        return (isNaN(timeA) ? 0 : timeA) - (isNaN(timeB) ? 0 : timeB);
      });

      const past = profileBookings.filter(b => {
        const lifecycle = getBookingLifecycle(b);
        return lifecycle.isPast;
      });

      past.sort((a, b) => {
        const timeA = new Date(a.slot || a.slotDate || 0).getTime();
        const timeB = new Date(b.slot || b.slotDate || 0).getTime();
        return (isNaN(timeB) ? 0 : timeB) - (isNaN(timeA) ? 0 : timeA);
      });
      
      setBookings(upcoming);
      setPastBookings(past);

      // Match explicit param booking if present
      let matchedBooking: Booking | null = null;
      if (paramBookingId) {
        matchedBooking = bookingsArr.find(b => b && (b._id === paramBookingId || b.id === paramBookingId)) || null;
      }

      // Next booking must only be chosen if not past, or if explicitly passed in paramBookingId
      const activeBooking = matchedBooking
        || upcoming.find((booking) => booking.status?.trim().toLowerCase() === "in_consultation")
        || upcoming[0]
        || null;
      setNextBooking(activeBooking);

      const matchedId = matchedBooking?._id || matchedBooking?.id;
      if (autoJoin && matchedId && matchedId !== autoJoinBookingRef.current) {
        autoJoinBookingRef.current = matchedId;
        void handleJoinCallRef.current?.(matchedBooking);
      }
    } catch (err) {
      console.error(err);
      setBookingLoadError("Consultations could not be loaded. Refresh to check for an active visit.");
      toast({ title: "Failed to load consultations", variant: "destructive" });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
    presenceService.connect();

    const unbindAccepted = presenceService.on("consultation:accepted", (data) => {
      console.log("Doctor accepted call:", data);
      toast({
        title: "Doctor accepted the call!",
        description: `${data?.doctorName || "Doctor"} is joining the video room now.`,
      });
    });

    const unbindMissed = presenceService.on("consultation:missed", (data) => {
      toast({
        title: "Doctor did not respond",
        description: data?.reason || "Doctor was unable to take the call. Please try again or choose another doctor.",
        variant: "destructive",
      });
    });

    const unbindAdmitted = presenceService.on("patient-admitted", (data) => {
      const bookingId = data?.bookingId;
      if (bookingId && bookingId === waitingBookingIdRef.current) {
        void handleJoinCallRef.current?.({ _id: bookingId, status: "in_consultation" } as Booking);
      }
    });

    const unbindEnded = presenceService.on("consultation:ended", (data) => {
      console.log("Consultation ended event received:", data);
      handleConsultationCompletedRef.current?.(data?.bookingId);
    });

    const unbindStatus = presenceService.on("booking:status", (data) => {
      console.log("Booking status event received:", data);
      if (data?.status === "postponed") {
        toast({
          title: "Appointment Postponed",
          description: `The doctor has postponed your consultation by ${data.postponeMinutes || 15} minutes (${data.reason || "Doctor handling emergency"}).`,
          variant: "destructive",
        });
        loadData();
      } else if (data?.status === "rejected" || data?.status === "cancelled") {
        toast({
          title: "Appointment Cancelled / Declined",
          description: data.reason || "The doctor declined this consultation request.",
          variant: "destructive",
        });
        loadData();
      } else if (data?.status === "completed") {
        handleConsultationCompletedRef.current?.(data?.bookingId);
      }
    });

    let bc: BroadcastChannel | null = null;
    try {
      if (typeof BroadcastChannel !== "undefined") {
        bc = new BroadcastChannel("onyx-telehealth-session");
        bc.onmessage = (event) => {
          const msg = event.data;
          if (msg?.type === "consultation-postponed") {
            toast({
              title: "Appointment Postponed",
              description: `Consultation postponed by ${msg.postponeMinutes || 15}m: ${msg.note || "Doctor attending emergency"}`,
              variant: "destructive",
            });
            loadData();
          } else if (msg?.type === "consultation-rejected") {
            toast({
              title: "Consultation Declined",
              description: msg.reason || "Doctor unable to take consultation",
              variant: "destructive",
            });
            loadData();
          } else if (msg?.type === "call-ended") {
            handleConsultationCompletedRef.current?.(msg?.bookingId);
          }
        };
      }
    } catch {}

    return () => {
      // Cleanup video call on unmount
      if (localAudioRef.current) localAudioRef.current.close();
      if (localVideoRef.current) localVideoRef.current.close();
      if (clientRef.current) clientRef.current.leave();
      unbindAccepted();
      unbindMissed();
      unbindAdmitted();
      unbindEnded();
      unbindStatus();
      if (bc) {
        try { bc.close(); } catch {}
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const formatTime = (secs: number) => {
    const m = Math.floor(secs / 60).toString().padStart(2, "0");
    const s = (secs % 60).toString().padStart(2, "0");
    return `${m}:${s}`;
  };

  const startAgoraCall = async (appId: string, channelName: string, token: string, userUid?: number | string | null) => {
    try {
      setIsRealCall(true);
      setRemoteUserConnected(false);
      setRemoteVideoTrackActive(false);

      // Clean up previous client if exists
      if (clientRef.current) {
        try { await clientRef.current.leave(); } catch (err) { console.debug("Agora client cleanup note:", err); }
      }

      const client = AgoraRTC.createClient({ mode: "rtc", codec: "vp8" });
      clientRef.current = client;

      // Handle doctor subscribing & publishing
      client.on("user-published", async (user: any, mediaType: "video" | "audio") => {
        try {
          await client.subscribe(user, mediaType);
          setRemoteUserConnected(true);

          if (mediaType === "video") {
            setRemoteVideoTrackActive(true);
            setTimeout(() => {
              try {
                const container = document.getElementById("remote-video-container");
                if (container) {
                  container.innerHTML = "";
                  user.videoTrack?.play(container);
                  console.log("[Agora RTC] Doctor video track playing in patient remote viewport");
                }
              } catch (e) {
                console.warn("[Agora RTC] Remote video playback note:", e);
              }
            }, 50);
          }

          if (mediaType === "audio") {
            try {
              user.audioTrack?.play();
              console.log("[Agora RTC] Doctor audio track playing");
            } catch (e) {
              console.warn("[Agora RTC] Audio autoplay note:", e);
            }
          }
        } catch (subErr) {
          console.error("[Agora RTC] Error subscribing to doctor:", subErr);
        }
      });

      client.on("user-unpublished", (user: any, mediaType: "video" | "audio") => {
        if (mediaType === "video") {
          setRemoteVideoTrackActive(false);
        }
      });

      client.on("user-left", () => {
        console.log("[Agora RTC] Doctor left call");
        setRemoteUserConnected(false);
        setRemoteVideoTrackActive(false);
        toast({ title: "The doctor disconnected", description: "Keep this room open while they reconnect." });
      });

      // Agora RTC Token Renewal Listener (1 hour expiry)
      client.on("token-privilege-will-expire", async () => {
        try {
          const bId = channelName.replace(/^room-/, "");
          console.log("[Agora RTC] Token privilege expiring, renewing for booking:", bId);
          if (bId) {
            const tokenRes = await apiRequest(`/api/video/token/${bId}`).catch(() => null);
            if (tokenRes?.token) {
              await client.renewToken(tokenRes.token);
              console.log("[Agora RTC] Token renewed successfully");
            }
          }
        } catch (renewErr) {
          console.warn("[Agora RTC] Failed to renew token:", renewErr);
        }
      });

      await client.join(appId, channelName, token, Number(userUid));

      // Initialize hardware mic and camera via native Agora SDK
      try {
        const localAudio = await AgoraRTC.createMicrophoneAudioTrack({
          AEC: true,
          ANS: true,
          AGC: true,
        });
        localAudioRef.current = localAudio;
        const localVideo = await AgoraRTC.createCameraVideoTrack({
          encoderConfig: "720p_1",
        });

        localVideoRef.current = localVideo;

        await client.publish([localAudio, localVideo]);
        console.log("[Agora RTC] Patient audio and video tracks published successfully");

        setTimeout(() => {
          try {
            const localContainer = document.getElementById("local-video-container");
            if (localContainer) {
              localContainer.innerHTML = "";
              localVideo.play(localContainer);
            }
          } catch (e) {
            console.warn("[Agora RTC] Local preview play note:", e);
          }
        }, 50);

        if (!micActive) {
          await localAudio.setEnabled(false);
        }
        if (!cameraActive) {
          await localVideo.setEnabled(false);
        }

        toast({ title: "Connected to telehealth call" });
      } catch (mediaErr) {
        console.warn("[Agora RTC] Media devices permission note:", mediaErr);
        setPermissionModalOpen(true);
        toast({
          title: "Camera & Mic Notice",
          description: "Operating in receive-only mode or permissions not granted.",
        });
      }

    } catch (err) {
      setIsRealCall(false);
      throw err;
    }
  };

  // Check if a slot has already passed for the given date
  const isSlotPast = (slotDateStr: string, slotStartTime: string) => {
    const now = new Date();
    const pad = (n: number) => n.toString().padStart(2, "0");
    const todayStr = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;

    if (slotDateStr < todayStr) return true;
    if (slotDateStr > todayStr) return false;

    const [h, m] = slotStartTime.split(":").map(Number);
    const slotMinutes = (h || 0) * 60 + (m || 0);
    const currentMinutes = now.getHours() * 60 + now.getMinutes();

    return slotMinutes <= currentMinutes;
  };

  const handleStartInstantCall = async () => {
    if (!instantDoctor) {
      toast({ title: "Please select a specialist doctor to consult with.", variant: "destructive" });
      return;
    }
    if (instantReportScope !== "none" && !instantConsentGranted) {
      toast({ title: "Please grant consent to share your selected diagnostic records.", variant: "destructive" });
      return;
    }

    try {
      setInstantCallStarting(true);
      const docId = instantDoctor._id || instantDoctor.id || "";
      const profileId = localStorage.getItem("selectedProfileId") || undefined;
      
      toast({ title: "Connecting instant consultation..." });

      // 1. Instant Timing: Current timestamp right now
      const now = new Date();
      const pad = (n: number) => n.toString().padStart(2, "0");
      const slotDate = now.toISOString();
      const slotTimeStart = `${pad(now.getHours())}:${pad(now.getMinutes())}`;
      const endD = new Date(now.getTime() + 30 * 60 * 1000);
      const slotTimeEnd = `${pad(endD.getHours())}:${pad(endD.getMinutes())}`;

      // 2. Prepare report sharing payload (ABDM & NMC guidelines)
      const reportSharingPayload = {
        scope: instantReportScope,
        selectedReportIds: instantReportScope === "selected" ? instantSelectedReportIds : [],
        patientConsent: {
          granted: instantReportScope !== "none" ? instantConsentGranted : false,
          purpose: "Instant Telehealth Consultation & Clinical Evaluation"
        }
      };

      await loadRazorpayScript();

      // 3. Create instant booking with real-time payload (matches handover spec Section 3.3)
      const bookingPayload: any = {
        slotDate,
        slotTimeStart,
        slotTimeEnd,
        profileId,
        type: "instant",
        reportSharing: reportSharingPayload,
        shareMedicalHistory: instantReportScope === "all",
        selectedReportIds: instantReportScope === "selected" ? instantSelectedReportIds : [],
      };

      if (paramReportId || (instantSelectedReportIds.length > 0 && instantSelectedReportIds[0])) {
        bookingPayload.reportId = paramReportId || instantSelectedReportIds[0];
      }

      console.log("[Instant Consultation Flow] Creating instant booking with real-time parameters:", {
        docId,
        ...bookingPayload
      });

      const response: any = await createBooking(docId, bookingPayload, profileId);

      console.log("[Instant Consultation Flow] createBooking API Response received:", response);

      if (response && response.error && !response.booking) {
        console.error("[Instant Consultation Flow] createBooking returned error:", response.error);
        toast({ 
          title: response.error?.description || response.error?.message || "Doctor Settlement Account Inactive",
          description: "The selected specialist cannot accept payments at this time. Please select another doctor.",
          variant: "destructive" 
        });
        setInstantCallStarting(false);
        return;
      }

      const bookingId = response.booking?._id || response.booking?.id || response._id || response.id;
      if (!bookingId) {
        throw new Error("Failed to get booking reference from server.");
      }

      // 4. Branch for Demo Mode (Backend has APP_ENV=dev and DEMO_FREE_CONSULTATIONS=true)
      const isDemoPayment = response?.demoPayment === true || response?.data?.demoPayment === true;
      if (isDemoPayment) {
        console.log("[Instant Consultation Flow] Demo Mode Active (demoPayment: true): Skipping Razorpay Checkout entirely.");
        setOpenInstantModal(false);
        toast({
          title: "Instant Consultation Activated (Demo Mode)",
          description: `Connecting live with Dr. ${instantDoctor.name}...`,
        });

        const instantBookingObj: Booking = response.booking || {
          _id: bookingId,
          id: bookingId,
          doctorId: {
            _id: docId,
            name: instantDoctor.name,
            specialty: instantDoctor.specialty,
            photo: instantDoctor.photo,
          },
          slot: slotDate,
          status: "confirmed",
          type: "instant",
          profileId,
        };

        setNextBooking(instantBookingObj);
        loadData();
        await handleJoinCall(instantBookingObj);
        return;
      }

      const razorpayOrderId = 
        response?.razorpayOrderId || 
        response?.paymentOrderId || 
        response?.orderId || 
        response?.order_id || 
        response?.order?.id || 
        response?.booking?.razorpayOrderId || 
        response?.booking?.paymentOrderId;

      const rzpKey = 
        response?.key || 
        response?.keyId || 
        response?.key_id || 
        response?.razorpayKey || 
        "rzp_live_SSEMZ6dhpfXToh";

      const calcAmount = 
        response?.amountPaise || 
        response?.amount || 
        response?.order?.amount || 
        response?.booking?.amountPaise || 
        response?.booking?.amount || 
        50000;

      console.log("[Instant Consultation Flow] Payment parameters:", { bookingId, razorpayOrderId, rzpKey, calcAmount });

      // 4. Launch Razorpay payment flow
      if (razorpayOrderId && (window as any).Razorpay) {
        setOpenInstantModal(false);
        const userDetails = { name: "", email: "", contact: "" };
        try {
          const userStr = localStorage.getItem("user");
          if (userStr) {
            const u = JSON.parse(userStr);
            userDetails.name = u.name || "";
            userDetails.email = u.email || "";
            userDetails.contact = u.phone || u.contact || "";
          }
        } catch { /* ignore */ }

        const options = {
          key: rzpKey,
          amount: calcAmount,
          currency: response.currency || response.order?.currency || "INR",
          name: "Onyx Health Plus",
          description: `Instant Consultation with Dr. ${instantDoctor.name}`,
          order_id: razorpayOrderId,
          config: {
            display: {
              blocks: {
                qr_block: {
                  name: "Scan & Pay via UPI QR",
                  instruments: [
                    {
                      method: "upi",
                      flows: ["qr"],
                    },
                  ],
                },
                other_block: {
                  name: "Other Payment Modes",
                  instruments: [
                    { method: "upi", flows: ["intent", "collect"] },
                    { method: "card" },
                    { method: "netbanking" },
                  ],
                },
              },
              sequence: ["block.qr_block", "block.other_block"],
              preferences: {
                show_default_blocks: true,
              },
            },
          },
          handler: async function (paymentRes: any) {
            console.log("[Instant Consultation Flow] Payment succeeded:", paymentRes);
            try {
              toast({ title: "Payment Confirmed!", description: "Activating consultation room..." });
              await confirmBooking({
                bookingId,
                razorpay_payment_id: paymentRes.razorpay_payment_id,
                razorpay_order_id: paymentRes.razorpay_order_id,
                razorpay_signature: paymentRes.razorpay_signature,
              });

              toast({
                title: "Consultation Confirmed!",
                description: `Connecting live with Dr. ${instantDoctor.name}...`,
              });

              const confirmedBooking: Booking = {
                _id: bookingId,
                id: bookingId,
                doctorId: {
                  _id: docId,
                  name: instantDoctor.name,
                  specialty: instantDoctor.specialty,
                  photo: instantDoctor.photo,
                },
                slot: slotDate,
                status: "confirmed",
                type: "instant",
                profileId,
              };

              setNextBooking(confirmedBooking);
              loadData();
              await handleJoinCall(confirmedBooking);
            } catch (confirmErr: any) {
              console.error("[Instant Consultation Flow] Backend confirmation failed:", confirmErr);
              toast({ title: confirmErr.message || "Failed to confirm consultation on backend", variant: "destructive" });
            } finally {
              setInstantCallStarting(false);
            }
          },
          prefill: {
            contact: userDetails.contact,
            email: userDetails.email,
            method: "upi",
          },
          theme: {
            color: "#0D9488",
          },
          modal: {
            ondismiss: function () {
              console.log("[Instant Consultation Flow] Checkout dismissed by user.");
              toast({ title: "Consultation payment cancelled", variant: "destructive" });
              setInstantCallStarting(false);
            },
          },
        };

        const rzp = new (window as any).Razorpay(options);

        rzp.on("payment.failed", function (failRes: any) {
          console.error("[Instant Consultation Flow] Razorpay payment failed:", failRes?.error);
          const errDesc = failRes?.error?.description || failRes?.error?.reason || "Payment was declined by bank or UPI app.";
          toast({
            title: "Payment Failed",
            description: errDesc,
            variant: "destructive",
          });
          setInstantCallStarting(false);
        });

        rzp.open();
        return;
      }

      // If Razorpay order was not generated/required (e.g. direct access mode)
      setOpenInstantModal(false);
      const instantBookingObj: Booking = response.booking || {
        _id: bookingId,
        id: bookingId,
        doctorId: {
          _id: docId,
          name: instantDoctor.name,
          specialty: instantDoctor.specialty,
          photo: instantDoctor.photo,
        },
        slot: slotDate,
        status: "confirmed",
        type: "instant",
        profileId,
      };

      setNextBooking(instantBookingObj);
      loadData();
      await handleJoinCall(instantBookingObj);

    } catch (err: any) {
      console.error("[Instant Consultation Flow] Call creation failed:", err);
      toast({ title: err?.message || "Failed to start direct consultation", variant: "destructive" });
    } finally {
      setInstantCallStarting(false);
    }
  };

  const handleJoinCall = async (booking?: Booking | null) => {
    const target = booking || nextBooking;
    const bookingId = target?._id || target?.id;
    if (!bookingId || joinInFlightRef.current || activeBookingIdRef.current) return;

    setCallFailure(undefined);
    setCompletedVisitId("");
    const status = target.status?.trim().toLowerCase();
    if (status === "confirmed") {
      waitingDetailsRef.current = target;
      waitingBookingIdRef.current = bookingId;
      setWaitingBookingId(bookingId);
      return;
    }
    if (status !== "in_consultation") {
      toast({ title: "This consultation is not ready to join", variant: "destructive" });
      return;
    }

    joinInFlightRef.current = true;
    setJoiningCall(true);
    activeBookingIdRef.current = bookingId;
    const waitingDetails = waitingDetailsRef.current;
    const details = [waitingDetails, nextBooking, ...bookings].find((item) =>
      item && (item._id || item.id) === bookingId
    );
    const roomBooking = { ...details, ...target, doctorId: target.doctorId || details?.doctorId };
    setCallBooking(roomBooking);
    try {
      const room = await apiRequest<{ token?: string; channelName?: string; appId?: string; uid?: number }>(
        `/api/video/token/${encodeURIComponent(bookingId)}`,
      );
      const appId = room.appId || import.meta.env.VITE_AGORA_APP_ID;
      if (!room.token || !room.channelName || !appId || !Number.isInteger(Number(room.uid)) || Number(room.uid) <= 0) {
        throw new Error("The server did not return valid video room credentials.");
      }
      setVideoToken(room.token);
      setInVideoCall(true);
      await startAgoraCall(appId, room.channelName, room.token, room.uid);
      waitingBookingIdRef.current = "";
      setWaitingBookingId("");
    } catch (error) {
      activeBookingIdRef.current = "";
      waitingBookingIdRef.current = "";
      setWaitingBookingId("");
      setInVideoCall(false);
      setCallBooking(null);
      setCallFailure({
        booking: roomBooking,
        message: error instanceof Error ? error.message : "Try joining again.",
      });
      const client = clientRef.current;
      clientRef.current = null;
      if (client) await client.leave().catch(() => undefined);
      toast({
        title: "Could not join the video call",
        description: error instanceof Error ? error.message : "Try joining again.",
        variant: "destructive",
      });
      void loadData();
    } finally {
      joinInFlightRef.current = false;
      setJoiningCall(false);
    }
  };
  handleJoinCallRef.current = handleJoinCall;

  const handleEndCall = async () => {
    activeBookingIdRef.current = "";
    try {
      if (localAudioRef.current) {
        localAudioRef.current.close();
        localAudioRef.current = null;
      }
      if (localVideoRef.current) {
        localVideoRef.current.close();
        localVideoRef.current = null;
      }
      if (clientRef.current) {
        await clientRef.current.leave();
        clientRef.current = null;
      }
    } catch (e) {
      console.debug("Agora cleanup note:", e);
    }

    setInVideoCall(false);
    setCallBooking(null);
    setRemoteUserConnected(false);
    setRemoteVideoTrackActive(false);
    setIsRealCall(false);
    toast({ title: "You left the video room" });
  };

  const handleConsultationCompleted = (completedBookingId?: string) => {
    console.log("[Telehealth] Consultation marked completed by doctor:", completedBookingId);

    if (!completedBookingId) return;
    const activeId = activeBookingIdRef.current;
    if (completedBookingId === waitingBookingIdRef.current) {
      waitingBookingIdRef.current = "";
      setWaitingBookingId("");
    }
    if (completedBookingId === activeId) {
      setCompletedVisitId(completedBookingId);
      void handleEndCall();
    }

    const targetId = completedBookingId || nextBooking?._id || nextBooking?.id || paramBookingId;
    if (targetId) {
      setBookings((prev) => prev.filter((b) => (b._id !== targetId && b.id !== targetId)));
      setLiveBookings((prev) => prev.filter((booking) => (booking._id || booking.id) !== targetId));
      setNextBooking((prev) => {
        if (prev && (prev._id === targetId || prev.id === targetId)) {
          return null;
        }
        return prev;
      });
    }

    // Refresh data from server to pull updated past consultations and any prescriptions
    loadData();

    toast({
      title: "Consultation Completed",
      description: "Your doctor has concluded this consultation session. Your medical records and summaries are updated.",
    });
  };
  handleConsultationCompletedRef.current = handleConsultationCompleted;

  // Real-time polling while in-call: if doctor completes booking on backend, exit immediately
  useEffect(() => {
    if (!inVideoCall) return;

    const currentBookingId = activeBookingIdRef.current;
    if (!currentBookingId) return;

    const pollInterval = setInterval(async () => {
      try {
        const res = await listBookings().catch(() => null);
        const bList = Array.isArray(res) ? res : res?.bookings || res?.data || [];
        const current = bList.find((b: any) => b && (b._id === currentBookingId || b.id === currentBookingId));
        if (current && (current.status?.toLowerCase() === "completed" || current.status?.toLowerCase() === "attended")) {
          console.log("[Telehealth] Booking detected as completed via backend poll:", currentBookingId);
          clearInterval(pollInterval);
          handleConsultationCompletedRef.current?.(currentBookingId);
        }
      } catch { /* ignore */ }
    }, 3000);

    return () => clearInterval(pollInterval);
  }, [inVideoCall, nextBooking, paramBookingId]);

  useEffect(() => {
    if (!waitingBookingId) return;
    let inFlight = false;
    let cancelled = false;
    const timer = window.setInterval(async () => {
      if (inFlight) return;
      inFlight = true;
      try {
        const response = await listBookings();
        if (cancelled || waitingBookingIdRef.current !== waitingBookingId) return;
        const items = Array.isArray(response) ? response : [];
        const match = items.find((item: Booking) => (item._id || item.id) === waitingBookingId);
        if (match?.status === "in_consultation") void handleJoinCallRef.current?.(match);
        if (match && ["completed", "attended", "rejected", "cancelled", "expired", "postponed"].includes(match.status)) {
          waitingBookingIdRef.current = "";
          setWaitingBookingId("");
          toast({ title: "This consultation is no longer waiting to start" });
        }
      } catch {
        // Keep waiting for the next status check after a connection interruption.
      } finally {
        inFlight = false;
      }
    }, 4000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [waitingBookingId, toast]);

  const toggleMic = async () => {
    const nextState = !micActive;
    setMicActive(nextState);
    if (localAudioRef.current) {
      try {
        await localAudioRef.current.setEnabled(nextState);
      } catch (err) {
        console.error("Error toggling microphone:", err);
      }
    }
  };

  const toggleCamera = async () => {
    const nextState = !cameraActive;
    setCameraActive(nextState);
    if (localVideoRef.current) {
      try {
        await localVideoRef.current.setEnabled(nextState);
      } catch (err) {
        console.error("Error toggling camera:", err);
      }
    }
  };

  const allVisitLogs = [
    ...pastBookings.map((b) => ({
      id: b._id || b.id,
      type: "telehealth" as const,
      date: new Date(b.slot || b.slotDate || b.createdAt || 0),
      booking: b,
    })),
    ...sessions.map((s) => ({
      id: s._id || s.id,
      type: "diagnostic" as const,
      date: new Date(s.createdAt || 0),
      session: s,
    })),
  ].sort((a, b) => b.date.getTime() - a.date.getTime());

  const totalLogsPages = Math.max(1, Math.ceil(allVisitLogs.length / logsPerPage));
  const paginatedVisitLogs = allVisitLogs.slice((logsPage - 1) * logsPerPage, logsPage * logsPerPage);

  interface TimelineEntry {
    id: string;
    type: "telehealth" | "diagnostic";
    date: Date;
    formattedTime: string;
    title: string;
    subtitle: string;
    badgeLabel: string;
    badgeClass: string;
    description: string;
    booking?: Booking;
    session?: Session;
  }

  const allTimelineItems: TimelineEntry[] = [
    ...pastBookings.map((b) => {
      const lc = getBookingLifecycle(b);
      return {
        id: b._id || b.id,
        type: "telehealth" as const,
        date: new Date(b.slot || b.slotDate || b.createdAt || 0),
        formattedTime: lc.formattedTime,
        title: b.doctorId?.name ? `Dr. ${b.doctorId.name}` : "Medical Practitioner",
        subtitle: b.doctorId?.specialty || "Telehealth Consultation",
        badgeLabel: lc.label,
        badgeClass: lc.badgeClass,
        description: lc.category === "missed" 
          ? "Appointment time passed and consultation was not attended."
          : lc.category === "completed"
          ? "Consultation successfully completed with medical specialist."
          : lc.category === "cancelled"
          ? "Consultation booking was cancelled."
          : "Consultation slot recorded.",
        booking: b,
      };
    }),
    ...sessions.map((session) => ({
      id: session._id || session.id,
      type: "diagnostic" as const,
      date: new Date(session.createdAt || 0),
      formattedTime: new Date(session.createdAt).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }),
      title: "Diagnostic Checkout Session",
      subtitle: session.productId?.name || "Onyx Diagnostic Device",
      badgeLabel: "Completed",
      badgeClass: "bg-emerald-50 text-emerald-700 border-emerald-200",
      description: "Diagnosed details synced with diagnostic panel. Medical equipment values recorded.",
      session,
    })),
  ].sort((a, b) => b.date.getTime() - a.date.getTime());

  const totalTimelinePages = Math.max(1, Math.ceil(allTimelineItems.length / timelinePerPage));
  const paginatedTimelineItems = allTimelineItems.slice((timelinePage - 1) * timelinePerPage, timelinePage * timelinePerPage);

  const waitingVisit = [nextBooking, ...bookings].find((booking) =>
    booking && (booking._id || booking.id) === waitingBookingId
  );
  const roomState = joiningCall ? "Connecting" : remoteUserConnected ? "Doctor connected" : "Waiting for doctor";

  return (
    <div className="space-y-6 animate-fadeIn">
      {/* Header */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-black text-slate-800 tracking-tight flex items-center gap-2">
            <Video className="h-8 w-8 text-[#2563eb]" /> Video consultations
          </h1>
          <p className="text-slate-500 text-sm mt-1">Start a consultation, join a scheduled visit, or review previous visits.</p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => setPermissionModalOpen(true)}
            className="rounded-full text-xs font-bold border-slate-200 text-slate-700 hover:text-blue-600 hover:border-blue-300 shadow-2xs h-9 px-3.5 flex items-center gap-1.5"
            title="Camera & Microphone Permissions"
          >
            <Camera className="h-3.5 w-3.5 text-blue-500" />
            <Mic className="h-3.5 w-3.5 text-emerald-500" />
            <span>Check camera and microphone</span>
          </Button>
          <Button variant="outline" size="icon" onClick={loadData} disabled={loading} className="rounded-full">
            <RefreshCcw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          </Button>
        </div>
      </div>

      {bookingLoadError && !inVideoCall && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-5 py-4 text-sm text-red-900">
          <p>{bookingLoadError}</p>
          <Button variant="outline" disabled={loading} onClick={() => void loadData()}>Refresh visits</Button>
        </div>
      )}

      {!inVideoCall && liveBookings.length > 0 && (
        <section aria-labelledby="live-visits-title" className="space-y-3 rounded-2xl border border-emerald-200 bg-emerald-50 px-5 py-4">
          <h2 id="live-visits-title" className="font-semibold text-emerald-950">Visits in progress</h2>
          <ul className="divide-y divide-emerald-200">
            {liveBookings.map((booking) => {
              const id = booking._id || booking.id;
              return (
                <li key={id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <div>
                    <p className="text-sm font-medium text-slate-900">{booking.doctorId?.name || "Video consultation"}</p>
                    <p className="text-xs text-slate-600">Booking #{id?.slice(-6).toUpperCase()}</p>
                  </div>
                  <Button disabled={joiningCall} onClick={() => void handleJoinCall(booking)}>Rejoin visit</Button>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {callFailure && !inVideoCall && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-5 py-4 text-sm text-red-900">
          <div>
            <p className="font-semibold">Could not connect to the video room</p>
            <p>{callFailure.message}</p>
          </div>
          <Button variant="outline" onClick={() => void handleJoinCall(callFailure.booking)}>Try again</Button>
        </div>
      )}

      {completedVisitId && !inVideoCall && (
        <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-5 py-4 text-sm text-emerald-900">
          <div>
            <p className="font-semibold">Your consultation is complete</p>
            <p>If your doctor issued a prescription, you can find it in Prescriptions.</p>
          </div>
          <Button variant="outline" onClick={() => navigate("/dashboard/user/prescriptions")}>View prescriptions</Button>
        </div>
      )}

      {waitingBookingId && !inVideoCall && (
        <section className="flex flex-col gap-5 rounded-2xl border border-blue-200 bg-blue-50 px-5 py-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-white text-blue-700">
              <Clock className="size-5" />
            </span>
            <div>
              <h2 className="font-semibold text-slate-900">Waiting room</h2>
              <p role="status" className="mt-1 text-sm text-slate-700">
                {joiningCall ? "Connecting to the video room…" :
                  waitingVisit?.doctorId?.name ? `Waiting for ${waitingVisit.doctorId.name} to admit you.` : "Waiting for your doctor to admit you."}
              </p>
              <p className="mt-1 text-xs text-slate-600">Keep this page open. The video room will open when your doctor admits you.</p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => setPermissionModalOpen(true)}>Check devices</Button>
            <Button variant="ghost" disabled={joiningCall} onClick={() => {
              waitingBookingIdRef.current = "";
              setWaitingBookingId("");
            }}>Leave waiting room</Button>
          </div>
        </section>
      )}
      {inVideoCall ? (
        /* LIVE CONSULTATION IMMERSIVE LARGE STAGE */
        <div className="space-y-4 animate-fadeIn">
          {/* Top In-Call HUD */}
          <div className="relative overflow-hidden bg-[#0A101D] text-white p-4 lg:px-6 rounded-[24px] border border-white/10 shadow-xl flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="relative">
                <div className="h-11 w-11 rounded-[16px] bg-gradient-to-br from-[#0ea5e9] to-[#2563eb] p-0.5 shadow-md shrink-0">
                  <div className="h-full w-full rounded-[14px] bg-[#0A101D] flex items-center justify-center font-black text-sm text-white">
                    {callBooking?.doctorId?.name ? callBooking.doctorId.name[0] : "DR"}
                  </div>
                </div>
                <span className="absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full bg-emerald-500 border-2 border-[#0A101D] animate-pulse" />
              </div>
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="text-base font-black text-white tracking-tight">
                    {callBooking?.doctorId?.name ? (callBooking.doctorId.name.toLowerCase().startsWith("dr") ? callBooking.doctorId.name : `Dr. ${callBooking.doctorId.name}`) : "Consulting Specialist"}
                  </h2>
                  <Badge role="status" className={remoteUserConnected
                    ? "border-emerald-400/30 bg-emerald-500/15 text-emerald-200"
                    : "border-amber-400/30 bg-amber-500/15 text-amber-200"}>
                    {roomState}
                  </Badge>
                </div>
                <p className="text-xs text-slate-400 font-medium">
                  {callBooking?.doctorId?.specialty || "Telehealth Consultation"} · Ref: {callBooking?._id ? `#${String(callBooking._id).slice(-6).toUpperCase()}` : "Active Call"}
                </p>
              </div>
            </div>

            {/* Right: Duration, Layout Toggle & Fullscreen */}
            <div className="flex items-center gap-2.5 flex-wrap">
              <div className="bg-white/10 backdrop-blur-md px-3.5 py-1.5 rounded-full border border-white/10 flex items-center gap-2 shadow-inner">
                <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
                <CallTimerBadge active={inVideoCall && remoteUserConnected} />
              </div>

              {/* View Mode Controller: Split Screen (Default) -> Full Width -> Full Screen */}
              <div className="bg-white/10 backdrop-blur-md p-1 rounded-xl border border-white/10 hidden sm:flex items-center text-xs gap-1">
                <button
                  onClick={() => {
                    setCallViewMode("split");
                    if (isCallFullscreen) toggleCallFullscreen();
                  }}
                  className={`px-3 py-1.5 rounded-lg font-bold transition-all flex items-center gap-1.5 ${
                    callViewMode === "split" && !isCallFullscreen
                      ? "bg-white/25 text-white shadow-xs ring-1 ring-white/20"
                      : "text-slate-300 hover:text-white"
                  }`}
                  title="Default: Split Screen (Side-by-side with Visit Details)"
                >
                  <SplitSquareVertical className="h-3.5 w-3.5" /> Split Screen
                </button>
                <button
                  onClick={() => {
                    setCallViewMode("large");
                    if (isCallFullscreen) toggleCallFullscreen();
                  }}
                  className={`px-3 py-1.5 rounded-lg font-bold transition-all flex items-center gap-1.5 ${
                    callViewMode === "large" && !isCallFullscreen
                      ? "bg-white/25 text-white shadow-xs ring-1 ring-white/20"
                      : "text-slate-300 hover:text-white"
                  }`}
                  title="Full Width: Expanded Video Canvas"
                >
                  <Maximize2 className="h-3.5 w-3.5" /> Full Width
                </button>
                <button
                  onClick={toggleCallFullscreen}
                  className={`px-3 py-1.5 rounded-lg font-bold transition-all flex items-center gap-1.5 ${
                    isCallFullscreen
                      ? "bg-amber-400/25 text-amber-300 shadow-xs ring-1 ring-amber-400/30"
                      : "text-slate-300 hover:text-white"
                  }`}
                  title={isCallFullscreen ? "Exit Fullscreen" : "Full Screen Native View"}
                >
                  {isCallFullscreen ? <Minimize2 className="h-3.5 w-3.5 text-amber-300" /> : <Maximize2 className="h-3.5 w-3.5" />}
                  <span>{isCallFullscreen ? "Exit Fullscreen" : "Full Screen"}</span>
                </button>
              </div>

              {/* Leave Call Button */}
              <Button
                onClick={handleEndCall}
                className="bg-rose-600 hover:bg-rose-700 text-white font-black text-xs h-9 px-4 rounded-xl shadow-md flex items-center gap-1.5"
              >
                <PhoneOff className="h-3.5 w-3.5" /> Leave
              </Button>
            </div>
          </div>

          {/* Video Stage Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* Main Video Viewport (Col-span 12 in large mode, 8 in split mode) */}
            <div
              className={`${
                callViewMode === "large" ? "lg:col-span-12" : "lg:col-span-8"
              } transition-all duration-300 w-full`}
            >
              <div
                ref={videoStageRef}
                className="relative w-full h-[74vh] min-h-[600px] max-h-[880px] rounded-[28px] overflow-hidden border border-white/10 shadow-[0_20px_50px_rgba(0,0,0,0.5)] bg-[#090D16] flex flex-col justify-between group"
              >
                {/* Remote Doctor Video Feed */}
                <div id="remote-video" className="absolute inset-0 w-full h-full object-cover">
                  <div
                    id="remote-video-container"
                    className={`absolute inset-0 w-full h-full object-cover z-0 ${
                      remoteVideoTrackActive && remoteUserConnected ? "block" : "hidden"
                    }`}
                  />

                  {/* Elegant Waiting / Connecting Screen */}
                  {(!remoteVideoTrackActive || !remoteUserConnected) && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center text-slate-300 z-10 p-6 text-center bg-gradient-to-b from-[#0F172A] via-[#090D16] to-[#050811]">
                      <div className="relative mb-5">
                        <div className="absolute -inset-4 rounded-full bg-[#0ea5e9]/15 animate-ping" />
                        <div className="absolute -inset-2 rounded-full bg-[#2563eb]/20 animate-pulse" />
                        <div className="relative h-28 w-28 rounded-full bg-gradient-to-br from-slate-800 to-slate-900 border border-white/15 flex items-center justify-center shadow-2xl">
                          <span className="text-3xl font-black text-white">
                            {callBooking?.doctorId?.name ? callBooking.doctorId.name[0] : "DR"}
                          </span>
                        </div>
                        <div className="absolute bottom-1 right-1 h-7 w-7 rounded-full bg-emerald-500 border-2 border-[#090D16] flex items-center justify-center">
                          <Video className="h-3.5 w-3.5 text-white" />
                        </div>
                      </div>

                      <h3 className="text-lg font-black text-white tracking-tight mb-1">
                        {remoteUserConnected
                          ? `${callBooking?.doctorId?.name || "Doctor"}'s Camera Paused`
                          : `Connecting with Dr. ${callBooking?.doctorId?.name || "Attending Specialist"}...`}
                      </h3>
                      <p className="text-xs text-slate-400 max-w-sm mb-4">
                        {remoteUserConnected
                          ? "Doctor video is currently unavailable."
                          : "The doctor’s audio or video will appear here when available."}
                      </p>

                      <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-white/5 border border-white/10 text-[11px] text-slate-300 font-mono">
                        <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
                        <span>Agora HD Engine Active</span>
                        <span className="text-white/20">|</span>
                        <span>E2E Encrypted</span>
                      </div>
                    </div>
                  )}

                  {remoteVideoTrackActive && remoteUserConnected && (
                    <div className="absolute bottom-5 left-5 z-20 bg-black/60 backdrop-blur-md px-3.5 py-1.5 rounded-full text-xs font-semibold text-emerald-400 flex items-center gap-2">
                      <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
                      <span>Dr. {callBooking?.doctorId?.name || "Consulting Specialist"}</span>
                    </div>
                  )}
                </div>

                {/* Floating Patient Self-View (PiP) */}
                <div 
                  id="local-video" 
                  className="absolute bottom-24 right-5 sm:right-7 w-44 h-32 sm:w-52 sm:h-38 rounded-[22px] overflow-hidden border-2 border-white/20 shadow-[0_10px_30px_rgba(0,0,0,0.6)] bg-slate-900/90 backdrop-blur-md z-20 group/pip transition-all hover:scale-105"
                >
                  <div
                    id="local-video-container"
                    className={`w-full h-full object-cover -scale-x-100 ${cameraActive ? "block" : "hidden"}`}
                  />
                  {!cameraActive && (
                    <div className="absolute inset-0 bg-slate-900 flex flex-col items-center justify-center text-slate-400 text-xs">
                      <VideoOff className="h-6 w-6 mb-1 text-rose-400" />
                      <span className="font-semibold text-[11px]">Camera Muted</span>
                    </div>
                  )}
                  <div className="absolute bottom-2 left-2 right-2 flex items-center justify-between text-[10px] font-bold z-10">
                    <span className="bg-black/70 backdrop-blur-md px-2 py-0.5 rounded-full text-white font-mono flex items-center gap-1">
                      <span className={`h-1.5 w-1.5 rounded-full ${micActive ? "bg-emerald-400" : "bg-rose-500"}`} />
                      You (Patient)
                    </span>
                  </div>
                </div>

                {/* Centered Floating Glassmorphic Control Dock */}
                <div className="absolute bottom-5 left-1/2 -translate-x-1/2 z-30 flex items-center gap-3 bg-slate-950/85 backdrop-blur-2xl border border-white/15 px-5 py-2.5 rounded-full shadow-[0_12px_40px_rgba(0,0,0,0.6)]">
                  {/* Microphone Toggle */}
                  <Button 
                    variant="ghost"
                    size="icon"
                    onClick={toggleMic}
                    className={`rounded-full h-11 w-11 transition-all ${
                      micActive ? "bg-white/10 hover:bg-white/20 text-white ring-1 ring-white/15" : "bg-rose-600 hover:bg-rose-700 text-white ring-2 ring-rose-500/50"
                    }`}
                    title={micActive ? "Mute Microphone" : "Unmute Microphone"}
                  >
                    {micActive ? <Mic className="h-5 w-5" /> : <MicOff className="h-5 w-5" />}
                  </Button>

                  {/* Camera Toggle */}
                  <Button 
                    variant="ghost"
                    size="icon"
                    onClick={toggleCamera}
                    className={`rounded-full h-11 w-11 transition-all ${
                      cameraActive ? "bg-white/10 hover:bg-white/20 text-white ring-1 ring-white/15" : "bg-rose-600 hover:bg-rose-700 text-white ring-2 ring-rose-500/50"
                    }`}
                    title={cameraActive ? "Turn Off Camera" : "Turn On Camera"}
                  >
                    {cameraActive ? <Video className="h-5 w-5" /> : <VideoOff className="h-5 w-5" />}
                  </Button>

                  {/* Permissions Settings */}
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={() => setPermissionModalOpen(true)}
                    className="rounded-full h-11 w-11 bg-white/10 hover:bg-white/20 text-white ring-1 ring-white/15"
                    title="Camera & Mic Settings"
                  >
                    <Sliders className="h-4.5 w-4.5 text-[#35B7C9]" />
                  </Button>

                  {/* Layout Toggle (Split Screen vs Full Width) */}
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={() => setCallViewMode(prev => prev === "large" ? "split" : "large")}
                    className="rounded-full h-11 w-11 bg-white/10 hover:bg-white/20 text-white ring-1 ring-white/15 hidden sm:flex"
                    title={callViewMode === "large" ? "Switch to Split Screen" : "Switch to Full Width Mode"}
                  >
                    {callViewMode === "large" ? <SplitSquareVertical className="h-4.5 w-4.5 text-blue-400" /> : <Maximize2 className="h-4.5 w-4.5 text-blue-400" />}
                  </Button>

                  {/* Fullscreen Toggle */}
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={toggleCallFullscreen}
                    className="rounded-full h-11 w-11 bg-white/10 hover:bg-white/20 text-white ring-1 ring-white/15"
                    title={isCallFullscreen ? "Exit Full Screen" : "Enter Full Screen"}
                  >
                    {isCallFullscreen ? <Minimize2 className="h-4.5 w-4.5 text-amber-300" /> : <Maximize2 className="h-4.5 w-4.5 text-amber-300" />}
                  </Button>

                  <div className="h-6 w-[1px] bg-white/20 mx-1" />

                  {/* Leave Consultation Button */}
                  <Button 
                    onClick={handleEndCall}
                    className="h-11 px-5 rounded-full bg-rose-600 hover:bg-rose-700 text-white font-extrabold text-xs shadow-lg shadow-rose-600/40 flex items-center gap-1.5"
                  >
                    <PhoneOff className="h-4 w-4" />
                    <span>Leave Call</span>
                  </Button>
                </div>
              </div>
            </div>

            {/* Split Companion Side Panel */}
            {callViewMode === "split" && (
              <div className="lg:col-span-4 space-y-4 animate-fadeIn">
                <Card className="bg-white border-slate-100 shadow-md rounded-[24px] p-5 space-y-4">
                  <div className="flex items-center gap-3 pb-3 border-b border-slate-100">
                    <div className="h-11 w-11 rounded-2xl bg-blue-50 text-[#2563eb] flex items-center justify-center font-black text-sm uppercase">
                      {callBooking?.doctorId?.name ? callBooking.doctorId.name[0] : "D"}
                    </div>
                    <div>
                      <h4 className="font-extrabold text-slate-800 text-sm">
                        Dr. {callBooking?.doctorId?.name || "Consulting Specialist"}
                      </h4>
                      <p className="text-xs text-slate-500 font-medium">
                        {callBooking?.doctorId?.specialty || "Telehealth Consultation"}
                      </p>
                    </div>
                  </div>

                  <div className="space-y-2 text-xs">
                    <div className="flex justify-between text-slate-500">
                      <span>Consultation Mode:</span>
                      <span className="font-bold text-slate-800 capitalize">{callBooking?.type || "Telehealth Video"}</span>
                    </div>
                    <div className="flex justify-between text-slate-500">
                      <span>Reason / Concern:</span>
                      <span className="font-bold text-slate-800 truncate max-w-[160px]">{callBooking?.condition || callBooking?.reason || "Clinical Evaluation"}</span>
                    </div>
                    <div className="flex justify-between text-slate-500">
                      <span>Booking ID:</span>
                      <span className="font-mono font-bold text-slate-700">{callBooking?._id ? `#${String(callBooking._id).slice(-6).toUpperCase()}` : "Active"}</span>
                    </div>
                  </div>

                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-100 space-y-1">
                    <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Clinical Notes</span>
                    <p className="text-xs text-slate-600 leading-relaxed font-medium">
                      After the visit, any prescription your doctor issues will appear in Prescriptions.
                    </p>
                  </div>
                </Card>
              </div>
            )}
          </div>
        </div>
      ) : (
        /* Regular Dual Column Grid when not in video call */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          {/* Left: Video Consultation Status / Active Call Panel */}
          <div className="lg:col-span-7 space-y-6">
            <Card className="bg-white border-slate-100 shadow-md rounded-[20px] p-6 relative overflow-hidden flex flex-col justify-between min-h-[300px]">
              
              <div className="space-y-4">
                <div className="flex items-center gap-3">
                  <div className="h-12 w-12 rounded-xl bg-[#0ea5e9]/10 text-[#2563eb] flex items-center justify-center">
                    <Video className="h-6 w-6" />
                  </div>
                  <div>
                    <h3 className="font-extrabold text-slate-800 text-base">Your next visit</h3>
                    {nextBooking ? (
                      (() => {
                        const lc = getBookingLifecycle(nextBooking);
                        return (
                          <Badge className={`${lc.badgeClass} border-none font-bold text-[9px] mt-1`}>
                            {lc.label}
                          </Badge>
                        );
                      })()
                    ) : paramReportId ? (
                      <Badge variant="secondary" className="bg-emerald-50 text-emerald-700 border-none font-bold text-[9px] mt-1">
                        Screening Report Attached
                      </Badge>
                    ) : (
                      <Badge variant="secondary" className="bg-slate-100 text-slate-600 border-none font-bold text-[9px] mt-1">
                        Portal Ready
                      </Badge>
                    )}
                  </div>
                </div>

                <p className="text-slate-500 text-xs leading-relaxed max-w-md">
                  Join when your scheduled visit is ready, or request a new consultation.
                </p>

                {nextBooking ? (
                  (() => {
                    const lc = getBookingLifecycle(nextBooking);
                    return (
                      <div className="space-y-2 max-w-md">
                        <div className="flex items-center gap-2.5 text-xs font-semibold text-slate-700 bg-slate-50 p-3.5 rounded-xl border border-slate-100">
                          <Clock className="h-4 w-4 text-[#2563eb] shrink-0" />
                          <div>
                            <div className="text-slate-800">
                              Upcoming visit with <span className="font-bold">{nextBooking.doctorId?.name || "Medical Practitioner"}</span>
                              {nextBooking.doctorId?.specialty ? ` (${nextBooking.doctorId.specialty})` : ""}
                            </div>
                            <div className="text-[11px] text-slate-500 font-medium mt-0.5">
                              {lc.formattedTime}
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })()
                ) : paramReportId ? (
                  <div className="flex items-center gap-2 text-xs font-semibold text-emerald-700 bg-emerald-50 p-3.5 rounded-xl border border-emerald-200 max-w-sm">
                    <CheckCircle2 className="h-4 w-4 text-emerald-600 flex-shrink-0" />
                    <span>Screening report attached to this consultation request.</span>
                  </div>
                ) : null}
              </div>

              {/* Action Buttons */}
              <div className="mt-8 flex flex-wrap items-center gap-3">
                <Button 
                  onClick={() => setOpenInstantModal(true)}
                  disabled={joiningCall || !!waitingBookingId}
                  variant={nextBooking ? "outline" : "default"}
                  className="h-11 rounded-xl px-5 text-sm"
                >
                  <Zap className="mr-2 size-4" /> Consult now
                </Button>

                {nextBooking ? (
                  <Button 
                    onClick={() => handleJoinCall()}
                    disabled={joiningCall || !!waitingBookingId || getBookingLifecycle(nextBooking).category !== "ready"}
                    className="h-11 rounded-xl px-5 text-sm"
                  >
                    <Video className="mr-2 size-4" /> {waitingBookingId ? "In waiting room" : "Join visit"}
                  </Button>
                ) : (
                  <Button 
                    onClick={() => navigate("/dashboard/user/appointments")}
                    variant="outline"
                    className="border-slate-200 text-slate-700 hover:bg-slate-50 font-bold rounded-xl shadow-xs h-11 px-5 text-xs flex items-center gap-2"
                  >
                    <Calendar className="h-4 w-4 text-[#2563eb]" /> Schedule For Later
                  </Button>
                )}

                <Button 
                  onClick={() => setPermissionModalOpen(true)}
                  variant="outline"
                  className="border-slate-200 text-slate-700 hover:text-blue-600 hover:border-blue-200 hover:bg-blue-50/50 font-bold rounded-xl shadow-xs h-11 px-4 text-xs flex items-center gap-1.5"
                  title="Test Camera & Microphone Permissions"
                >
                  <Sliders className="h-4 w-4 text-[#2563eb]" /> Camera & Mic Setup
                </Button>
              </div>

            </Card>

          {/* Consultation Summaries List */}
          <Card className="bg-white border-slate-100 shadow-sm rounded-[20px]">
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between">
                <div>
                  <CardTitle className="text-base font-extrabold text-slate-800">Visit Summary Logs</CardTitle>
                  <CardDescription className="text-xs text-slate-400">Summaries, prescriptions and doctor suggestions from completed visits</CardDescription>
                </div>
                {allVisitLogs.length > 0 && (
                  <Badge variant="secondary" className="bg-slate-100 text-slate-600 font-bold text-[10px] px-2 py-0.5">
                    {allVisitLogs.length} Records
                  </Badge>
                )}
              </div>
            </CardHeader>
            <CardContent>
              {loading ? (
                <div className="h-32 bg-slate-50 rounded-xl animate-pulse"></div>
              ) : allVisitLogs.length === 0 ? (
                <p className="text-center py-6 text-xs text-slate-400">No summary logs available yet</p>
              ) : (
                <div className="space-y-4">
                  <div className="divide-y divide-slate-100">
                    {paginatedVisitLogs.map((log) => {
                      if (log.type === "telehealth" && log.booking) {
                        const b = log.booking;
                        const lc = getBookingLifecycle(b);
                        const isOpeningThisRx = openingRxId === (b._id || b.id);

                        return (
                          <div key={log.id} className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                            <div className="flex items-start gap-3">
                              <div className="h-9 w-9 rounded-xl bg-blue-50 text-[#2563eb] flex items-center justify-center shrink-0 font-black text-xs uppercase">
                                {b.doctorId?.name ? b.doctorId.name[0] : "D"}
                              </div>
                              <div className="space-y-0.5">
                                <div className="flex items-center gap-2">
                                  <h4 className="font-extrabold text-slate-800 text-xs">
                                    Dr. {b.doctorId?.name || "Medical Practitioner"}
                                  </h4>
                                  <Badge className={`${lc.badgeClass} text-[8px] font-bold px-1.5 py-0`}>
                                    {lc.label}
                                  </Badge>
                                </div>
                                <span className="text-[10px] text-slate-400 font-medium block">
                                  {lc.formattedTime} • {b.doctorId?.specialty || "Telehealth Consultation"}
                                </span>
                              </div>
                            </div>

                            <div className="flex items-center gap-2 self-start sm:self-auto shrink-0">
                              <Button
                                onClick={() => handleViewDoctorNotes(b)}
                                variant="outline"
                                size="sm"
                                className="text-[10.5px] font-bold h-7 px-2.5 rounded-lg border-slate-200 text-slate-700 hover:text-blue-600 hover:border-blue-200 hover:bg-blue-50/50 flex items-center gap-1 shadow-2xs"
                                title="View Doctor In-Consultation Notes"
                              >
                                <FileText className="h-3 w-3 text-[#2563eb]" />
                                Doctor Notes
                              </Button>

                              <Button
                                onClick={() => handleDirectOpenPrescription(b)}
                                disabled={isOpeningThisRx}
                                variant="outline"
                                size="sm"
                                className="text-[10.5px] font-bold h-7 px-2.5 rounded-lg border-slate-200 text-slate-700 hover:text-blue-600 hover:border-blue-200 hover:bg-blue-50/50 flex items-center gap-1 shadow-2xs"
                                title="Directly Open Prescription PDF"
                              >
                                {isOpeningThisRx ? (
                                  <RefreshCcw className="h-3 w-3 animate-spin text-[#2563eb]" />
                                ) : (
                                  <Printer className="h-3 w-3 text-[#2563eb]" />
                                )}
                                Rx PDF
                              </Button>
                            </div>
                          </div>
                        );
                      }

                      if (log.type === "diagnostic" && log.session) {
                        const session = log.session;
                        return (
                          <div key={log.id} className="py-4 flex items-center justify-between gap-4">
                            <div className="flex items-start gap-3">
                              <div className="h-9 w-9 rounded-xl bg-slate-100 flex items-center justify-center text-slate-500 shrink-0">
                                <CheckCircle2 className="h-4.5 w-4.5 text-[#2563eb]" />
                              </div>
                              <div>
                                <h4 className="font-extrabold text-slate-800 text-xs">Diagnostic Checkout Session</h4>
                                <span className="text-[9px] text-slate-400 font-semibold block mt-0.5">
                                  Conducted {new Date(session.createdAt).toLocaleDateString()} • {session.productId?.name || "Onyx Diagnostic Device"}
                                </span>
                              </div>
                            </div>
                            <Button 
                              onClick={() => {
                                setSelectedSession(session);
                                setOpenDetailDialog(true);
                              }}
                              variant="ghost" 
                              size="sm" 
                              className="text-[#2563eb] font-bold text-xs"
                            >
                              View Summary
                            </Button>
                          </div>
                        );
                      }

                      return null;
                    })}
                  </div>

                  {/* Visit Summary Logs Pagination */}
                  {allVisitLogs.length > logsPerPage && (
                    <div className="flex items-center justify-between pt-3 border-t border-slate-100 text-xs">
                      <span className="text-slate-400 text-[11px] font-medium">
                        Page <span className="font-bold text-slate-700">{logsPage}</span> of{" "}
                        <span className="font-bold text-slate-700">{totalLogsPages}</span>
                      </span>
                      <div className="flex items-center gap-1.5">
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={logsPage <= 1}
                          onClick={() => setLogsPage(prev => Math.max(prev - 1, 1))}
                          className="h-7 px-2 text-xs font-bold rounded-lg border-slate-200 hover:bg-slate-50 disabled:opacity-40"
                        >
                          <ChevronLeft className="h-3.5 w-3.5 mr-0.5" /> Prev
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={logsPage >= totalLogsPages}
                          onClick={() => setLogsPage(prev => Math.min(prev + 1, totalLogsPages))}
                          className="h-7 px-2 text-xs font-bold rounded-lg border-slate-200 hover:bg-slate-50 disabled:opacity-40"
                        >
                          Next <ChevronRight className="h-3.5 w-3.5 ml-0.5" />
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </CardContent>
          </Card>

        </div>

        {/* Right: History timelines */}
        <div className="lg:col-span-5 space-y-6">
          <Card className="bg-white border-slate-100 shadow-sm rounded-[20px]">
            <CardHeader>
              <div className="flex items-center justify-between">
                <div>
                  <CardTitle className="text-base font-extrabold text-slate-800">Consultation Timeline</CardTitle>
                  <CardDescription className="text-xs text-slate-400">Your health journey and milestone checkups</CardDescription>
                </div>
                {allTimelineItems.length > 0 && (
                  <Badge variant="secondary" className="bg-slate-100 text-slate-600 font-bold text-[10px] px-2 py-0.5">
                    {allTimelineItems.length} Milestones
                  </Badge>
                )}
              </div>
            </CardHeader>
            <CardContent>
              {loading ? (
                <div className="h-32 bg-slate-50 rounded-xl animate-pulse"></div>
              ) : allTimelineItems.length === 0 ? (
                <p className="text-center py-6 text-xs text-slate-400">No consultation history recorded</p>
              ) : (
                <div className="space-y-4">
                  <div className="space-y-5">
                    {paginatedTimelineItems.map((item, idx) => {
                      const itemNumber = (timelinePage - 1) * timelinePerPage + idx + 1;
                      const isLastOnPage = idx === paginatedTimelineItems.length - 1;

                      return (
                        <div key={item.id} className="flex gap-4 relative">
                          {!isLastOnPage && (
                            <div className="absolute left-[15px] top-[30px] bottom-[-20px] w-0.5 bg-slate-100"></div>
                          )}
                          
                          <div className={`h-8 w-8 rounded-full border border-slate-200 flex items-center justify-center text-xs font-bold shrink-0 shadow-xs ${
                            item.type === "diagnostic" ? "bg-emerald-50 text-emerald-600" : "bg-blue-50 text-[#2563eb]"
                          }`}>
                            {itemNumber}
                          </div>

                          <div className="space-y-1 bg-slate-50/60 hover:bg-slate-50 transition-colors p-3.5 rounded-xl border border-slate-100 flex-1">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[9px] text-slate-400 font-extrabold uppercase tracking-wider block">
                                {item.formattedTime}
                              </span>
                              <Badge className={`${item.badgeClass} text-[8px] font-bold px-2 py-0.5`}>
                                {item.badgeLabel}
                              </Badge>
                            </div>
                            <h4 className="font-extrabold text-slate-800 text-xs">
                              {item.title}
                            </h4>
                            <p className="text-[9.5px] text-slate-500 font-semibold leading-relaxed pt-0.5">
                              {item.description}
                            </p>
                            {item.type === "telehealth" && item.booking && (
                              <button
                                onClick={() => handleViewDoctorNotes(item.booking)}
                                className="mt-1 text-[10px] font-bold text-[#2563eb] hover:underline flex items-center gap-1 cursor-pointer"
                              >
                                <FileText className="h-2.5 w-2.5" /> View Doctor Notes & Summary
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Timeline Pagination */}
                  {allTimelineItems.length > timelinePerPage && (
                    <div className="flex items-center justify-between pt-3 border-t border-slate-100 text-xs">
                      <span className="text-slate-400 text-[11px] font-medium">
                        Page <span className="font-bold text-slate-700">{timelinePage}</span> of{" "}
                        <span className="font-bold text-slate-700">{totalTimelinePages}</span>
                      </span>
                      <div className="flex items-center gap-1.5">
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={timelinePage <= 1}
                          onClick={() => setTimelinePage(prev => Math.max(prev - 1, 1))}
                          className="h-7 px-2 text-xs font-bold rounded-lg border-slate-200 hover:bg-slate-50 disabled:opacity-40"
                        >
                          <ChevronLeft className="h-3.5 w-3.5 mr-0.5" /> Prev
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={timelinePage >= totalTimelinePages}
                          onClick={() => setTimelinePage(prev => Math.min(prev + 1, totalTimelinePages))}
                          className="h-7 px-2 text-xs font-bold rounded-lg border-slate-200 hover:bg-slate-50 disabled:opacity-40"
                        >
                          Next <ChevronRight className="h-3.5 w-3.5 ml-0.5" />
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </CardContent>
          </Card>
        </div>

      </div>
      )}

      {/* Diagnostic Session Summary Logs Dialog */}
      <Dialog open={openDetailDialog} onOpenChange={setOpenDetailDialog}>
        <DialogContent className="sm:max-w-md rounded-[20px] p-6 border-none shadow-2xl">
          <DialogHeader>
            <DialogTitle className="text-slate-800 font-black text-xl flex items-center gap-2">
              <CheckCircle2 className="h-5 w-5 text-emerald-500" /> Diagnostic Summary
            </DialogTitle>
            <DialogDescription className="text-slate-500 text-xs">
              Milestone values and diagnostic results recorded during checkout.
            </DialogDescription>
          </DialogHeader>

          {selectedSession && (
            <div className="space-y-4 mt-2">
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-100 space-y-3 text-xs text-slate-600">
                <div className="flex justify-between">
                  <span className="font-bold text-slate-500">Date & Time:</span>
                  <span className="font-semibold text-slate-800">{new Date(selectedSession.createdAt).toLocaleString()}</span>
                </div>
                <div className="flex justify-between">
                  <span className="font-bold text-slate-500">Diagnostic Equipment:</span>
                  <span className="font-semibold text-slate-800">{selectedSession.productId?.name || "Onyx Diagnostic Device"}</span>
                </div>
                <div className="flex justify-between">
                  <span className="font-bold text-slate-500">Device Model No:</span>
                  <span className="font-semibold text-slate-800">{selectedSession.productId?.modelNo || "—"}</span>
                </div>
                <div className="flex justify-between">
                  <span className="font-bold text-slate-500">Billing Status:</span>
                  <Badge className="bg-emerald-100 text-emerald-800 border-none font-bold text-[8px]">Paid</Badge>
                </div>
              </div>

              <div className="space-y-2">
                <h4 className="text-xs font-bold text-slate-700 uppercase tracking-wider">Clinical Observations</h4>
                <div className="p-3 bg-white border border-slate-100 rounded-lg text-xs font-semibold text-slate-500 leading-relaxed">
                  {selectedSession.notes || selectedSession.clinicalObservations || selectedSession.suggestions || "No clinical observations recorded for this diagnostic checkout."}
                </div>
              </div>

              <DialogFooter className="flex justify-end pt-4">
                <Button 
                  onClick={() => setOpenDetailDialog(false)}
                  className="bg-[#2563eb] text-white font-bold rounded-xl shadow-md text-xs px-5"
                >
                  Close Summary
                </Button>
              </DialogFooter>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Doctor Consultation Summary & Clinical Notes Dialog */}
      <Dialog open={!!selectedBookingForNotes} onOpenChange={(open) => !open && setSelectedBookingForNotes(null)}>
        <DialogContent className="sm:max-w-lg rounded-[22px] p-6 border-none shadow-2xl">
          <DialogHeader>
            <DialogTitle className="text-slate-800 font-black text-xl flex items-center gap-2">
              <Stethoscope className="h-5 w-5 text-[#2563eb]" /> Doctor Consultation Summary
            </DialogTitle>
            <DialogDescription className="text-slate-500 text-xs">
              Clinical observations, doctor's notes, and prescription advice from this visit.
            </DialogDescription>
          </DialogHeader>

          {selectedBookingForNotes && (
            <div className="space-y-4 mt-2">
              {/* Doctor Header Card */}
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-100 flex items-start justify-between gap-3">
                <div className="flex items-start gap-3">
                  <div className="h-10 w-10 rounded-xl bg-blue-50 text-[#2563eb] flex items-center justify-center font-black text-sm uppercase shrink-0">
                    {selectedBookingForNotes.doctorId?.name ? selectedBookingForNotes.doctorId.name[0] : "D"}
                  </div>
                  <div>
                    <h4 className="font-extrabold text-slate-800 text-sm">
                      Dr. {selectedBookingForNotes.doctorId?.name || "Consulting Specialist"}
                    </h4>
                    <p className="text-[11px] text-slate-400 font-semibold">
                      {selectedBookingForNotes.doctorId?.specialty || "Telehealth Consultation"}
                    </p>
                    <span className="text-[10px] text-slate-400 block mt-0.5">
                      {getBookingLifecycle(selectedBookingForNotes).formattedTime}
                    </span>
                  </div>
                </div>
                <Badge className={`${getBookingLifecycle(selectedBookingForNotes).badgeClass} text-[8.5px] font-bold px-2 py-0.5`}>
                  {getBookingLifecycle(selectedBookingForNotes).label}
                </Badge>
              </div>

              {notesLoading ? (
                <div className="space-y-3 py-4">
                  <div className="h-16 bg-slate-50 rounded-xl animate-pulse" />
                  <div className="h-20 bg-slate-50 rounded-xl animate-pulse" />
                </div>
              ) : (
                <>
                  {/* Clinical Diagnosis (if present) */}
                  {bookingNotesData?.diagnosis && (
                    <div className="p-3 bg-blue-50/50 rounded-xl border border-blue-100/70 text-xs text-slate-700 flex items-start gap-2">
                      <Sparkles className="h-4 w-4 text-[#2563eb] shrink-0 mt-0.5" />
                      <div>
                        <span className="text-[9.5px] font-bold text-slate-400 uppercase tracking-wider block">Clinical Diagnosis</span>
                        <span className="font-extrabold text-slate-800">{bookingNotesData.diagnosis}</span>
                      </div>
                    </div>
                  )}

                  {/* Doctor In-Consultation Notes */}
                  <div className="space-y-1.5">
                    <h4 className="text-xs font-bold text-slate-700 uppercase tracking-wider flex items-center gap-1.5">
                      <FileText className="h-3.5 w-3.5 text-[#2563eb]" /> Doctor's Clinical Notes & Advice
                    </h4>
                    <div className="p-3.5 bg-slate-50/70 rounded-xl border border-slate-100 text-xs font-medium text-slate-700 leading-relaxed whitespace-pre-wrap">
                      {bookingNotesData?.notes}
                    </div>
                  </div>

                  {/* Prescribed Medications */}
                  {bookingNotesData?.medications && bookingNotesData.medications.length > 0 && (
                    <div className="space-y-2">
                      <h4 className="text-xs font-bold text-slate-700 uppercase tracking-wider flex items-center gap-1.5">
                        <Pill className="h-3.5 w-3.5 text-[#f2052c]" /> Prescribed Medicines ({bookingNotesData.medications.length})
                      </h4>
                      <div className="max-h-36 overflow-y-auto space-y-1.5 pr-1">
                        {bookingNotesData.medications.map((m: any, idx: number) => (
                          <div key={idx} className="p-2.5 rounded-lg bg-white border border-slate-100 flex items-center justify-between text-xs">
                            <div className="font-bold text-slate-800">{m.name || (typeof m === 'string' ? m : "Medicine")}</div>
                            <div className="text-[10.5px] text-slate-500 font-semibold">{m.dosage || m.frequency || "As prescribed"}</div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              )}

              <DialogFooter className="flex flex-col sm:flex-row items-center justify-between gap-2 pt-3 border-t border-slate-100">
                {bookingNotesData?.prescriptionObj ? (
                  <Button
                    onClick={() => {
                      handleDirectOpenPrescription(selectedBookingForNotes);
                    }}
                    className="w-full sm:w-auto bg-[#2563eb] text-white font-bold rounded-xl shadow-xs text-xs px-4 h-9 flex items-center gap-1.5"
                  >
                    <Printer className="h-3.5 w-3.5" /> Open Official Prescription PDF
                  </Button>
                ) : (
                  <div />
                )}
                <Button 
                  variant="outline"
                  onClick={() => setSelectedBookingForNotes(null)}
                  className="w-full sm:w-auto border-slate-200 text-slate-700 font-bold rounded-xl text-xs px-4 h-9"
                >
                  Close
                </Button>
              </DialogFooter>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Instant Direct Consultation Dialog */}
      <Dialog open={openInstantModal} onOpenChange={setOpenInstantModal}>
        <DialogContent className="sm:max-w-xl md:max-w-2xl p-0 overflow-hidden rounded-[26px] border border-slate-100 shadow-2xl bg-white max-h-[92vh] flex flex-col">
          {/* Top accent gradient */}
          <div className="h-1.5 w-full bg-gradient-to-r from-emerald-400 via-teal-500 to-[#2563eb]" />

          {/* Header */}
          <div className="px-6 pt-5 pb-3 border-b border-slate-100">
            <div className="flex items-center gap-2 mb-1">
              <Badge className="bg-emerald-50 text-emerald-700 border border-emerald-200 font-bold text-[9px] uppercase tracking-wider px-2 py-0.5 flex items-center gap-1">
                <Zap className="h-2.5 w-2.5 fill-emerald-600" /> Direct / Instant Consultation
              </Badge>
              <span className="text-[11px] text-slate-400 font-medium">No Appointment Needed</span>
            </div>
            <DialogTitle className="text-xl font-black text-slate-800 tracking-tight">
              Connect Directly with a Doctor
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              Initiate an instant telehealth video call. The doctor will receive a live ring notification immediately.
            </DialogDescription>
          </div>

          {/* Body */}
          <div className="flex-1 overflow-y-auto px-6 py-4 space-y-5">
            {/* 1. Doctor Selector */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-bold text-slate-700 uppercase tracking-wider flex items-center gap-1.5">
                  <User className="h-3.5 w-3.5 text-[#2563eb]" /> Select Specialist *
                </label>
                <span className="text-[10px] text-emerald-600 font-bold bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-100">
                  Select verified doctor
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-48 overflow-y-auto pr-1">
                {doctors.map((doc) => {
                  const docId = doc._id || doc.id;
                  const isSelected = (instantDoctor?._id || instantDoctor?.id) === docId;
                  return (
                    <div
                      key={docId}
                      onClick={() => setInstantDoctor(doc)}
                      className={`p-3 rounded-xl border transition-all cursor-pointer flex items-center gap-3 ${
                        isSelected
                          ? "bg-emerald-50/70 border-emerald-500 ring-2 ring-emerald-500/20 shadow-xs"
                          : "bg-white border-slate-200 hover:border-slate-300 hover:bg-slate-50"
                      }`}
                    >
                      <div className="h-10 w-10 rounded-full bg-emerald-500/10 text-emerald-700 font-black text-sm flex items-center justify-center shrink-0">
                        {doc.name[0]}
                      </div>
                      <div className="overflow-hidden flex-1">
                        <h4 className="text-xs font-extrabold text-slate-800 truncate">{doc.name}</h4>
                        <p className="text-[10px] text-slate-500 font-medium capitalize truncate">{doc.specialty}</p>
                        <div className="flex items-center gap-1 text-[9px] text-amber-500 font-bold mt-0.5">
                          <span>★ {doc.rating || "4.8"}</span>
                          <span className="text-slate-300">•</span>
                          <span className="text-slate-400 font-semibold">{doc.experience || "10+ Yrs"}</span>
                        </div>
                      </div>
                      {isSelected && <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* 2. Medical History & Report Sharing (ABDM & NMC) */}
            <div className="space-y-3 pt-3 border-t border-slate-100">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5">
                <label className="text-xs font-bold text-slate-700 uppercase tracking-wider flex items-center gap-1.5">
                  <FileText className="h-3.5 w-3.5 text-[#2563eb]" /> Medical History & Report Sharing *
                </label>
                <Badge variant="secondary" className="bg-emerald-50 text-emerald-700 border border-emerald-200 font-bold text-[8.5px] px-2 py-0.5 w-fit">
                  ABDM & NMC Compliant
                </Badge>
              </div>

              <p className="text-[11px] text-slate-500 leading-relaxed">
                Choose which diagnostic screening reports you want to securely share with {instantDoctor ? `Dr. ${instantDoctor.name}` : "the doctor"} during this instant visit.
              </p>

              {/* Scope cards */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div
                  onClick={() => setInstantReportScope("all")}
                  className={`p-3 rounded-xl border transition-all cursor-pointer flex flex-col justify-between ${
                    instantReportScope === "all"
                      ? "bg-emerald-50/70 border-emerald-500 ring-2 ring-emerald-500/20 shadow-xs"
                      : "bg-white border-slate-200 hover:border-slate-300 hover:bg-slate-50"
                  }`}
                >
                  <div className="space-y-1">
                    <div className="flex items-center justify-between">
                      <span className={`text-xs font-extrabold ${instantReportScope === "all" ? "text-emerald-700" : "text-slate-800"}`}>
                        Full History
                      </span>
                      <Badge className="bg-emerald-100 text-emerald-800 text-[8px] font-bold border-none px-1 py-0">
                        Recommended
                      </Badge>
                    </div>
                    <p className="text-[10px] text-slate-500 leading-normal">
                      Share all diagnostic screening reports with the doctor.
                    </p>
                  </div>
                </div>

                <div
                  onClick={() => setInstantReportScope("selected")}
                  className={`p-3 rounded-xl border transition-all cursor-pointer flex flex-col justify-between ${
                    instantReportScope === "selected"
                      ? "bg-emerald-50/70 border-emerald-500 ring-2 ring-emerald-500/20 shadow-xs"
                      : "bg-white border-slate-200 hover:border-slate-300 hover:bg-slate-50"
                  }`}
                >
                  <div className="space-y-1">
                    <div className="flex items-center justify-between">
                      <span className={`text-xs font-extrabold ${instantReportScope === "selected" ? "text-emerald-700" : "text-slate-800"}`}>
                        Select Reports
                      </span>
                      {instantSelectedReportIds.length > 0 && (
                        <Badge className="bg-emerald-600 text-white text-[8px] font-bold border-none px-1.5 py-0">
                          {instantSelectedReportIds.length} picked
                        </Badge>
                      )}
                    </div>
                    <p className="text-[10px] text-slate-500 leading-normal">
                      Pick only specific reports to share with the doctor.
                    </p>
                  </div>
                </div>

                <div
                  onClick={() => setInstantReportScope("none")}
                  className={`p-3 rounded-xl border transition-all cursor-pointer flex flex-col justify-between ${
                    instantReportScope === "none"
                      ? "bg-emerald-50/70 border-emerald-500 ring-2 ring-emerald-500/20 shadow-xs"
                      : "bg-white border-slate-200 hover:border-slate-300 hover:bg-slate-50"
                  }`}
                >
                  <div className="space-y-1">
                    <div className="flex items-center justify-between">
                      <span className={`text-xs font-extrabold ${instantReportScope === "none" ? "text-emerald-700" : "text-slate-800"}`}>
                        Do Not Share
                      </span>
                      <Lock className="h-3 w-3 text-slate-400" />
                    </div>
                    <p className="text-[10px] text-slate-500 leading-normal">
                      Connect without sharing diagnostic reports.
                    </p>
                  </div>
                </div>
              </div>

              {/* Sub-list of reports when 'selected' */}
              {instantReportScope === "selected" && (
                <div className="p-3 bg-slate-50/80 rounded-xl border border-slate-200/80 space-y-2 animate-fadeIn">
                  <span className="text-[10.5px] font-bold text-slate-700 uppercase tracking-wider block">
                    Available Reports ({availableReports.length})
                  </span>
                  {availableReports.length === 0 ? (
                    <p className="text-xs text-slate-400 py-2">No uploaded reports found for this profile.</p>
                  ) : (
                    <div className="max-h-36 overflow-y-auto space-y-1.5 pr-1">
                      {availableReports.map((rep) => {
                        const repId = rep._id || rep.id;
                        const isChecked = instantSelectedReportIds.includes(repId);
                        return (
                          <label
                            key={repId}
                            className={`flex items-center justify-between p-2 rounded-lg border text-xs cursor-pointer transition-all ${
                              isChecked
                                ? "bg-emerald-50 border-emerald-200 text-emerald-950 font-semibold"
                                : "bg-white border-slate-200 text-slate-700 hover:bg-slate-50"
                            }`}
                          >
                            <div className="flex items-center gap-2 overflow-hidden">
                              <input
                                type="checkbox"
                                checked={isChecked}
                                onChange={(e) => {
                                  if (e.target.checked) {
                                    setInstantSelectedReportIds([...instantSelectedReportIds, repId]);
                                  } else {
                                    setInstantSelectedReportIds(instantSelectedReportIds.filter(id => id !== repId));
                                  }
                                }}
                                className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 h-3.5 w-3.5"
                              />
                              <span className="truncate">{rep.reportCode || rep.name || `Report #${repId.slice(-6)}`}</span>
                            </div>
                            <span className="text-[10px] text-slate-400 shrink-0">
                              {new Date(rep.createdAt || Date.now()).toLocaleDateString()}
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* Consent Checkbox */}
              {instantReportScope !== "none" && instantDoctor && (
                <div className="p-3 bg-emerald-50/60 rounded-xl border border-emerald-200/70 flex items-start gap-2.5">
                  <input
                    type="checkbox"
                    id="instant-consult-consent"
                    checked={instantConsentGranted}
                    onChange={(e) => setInstantConsentGranted(e.target.checked)}
                    className="mt-0.5 rounded border-emerald-300 text-emerald-600 focus:ring-emerald-500 h-4 w-4 shrink-0"
                  />
                  <label htmlFor="instant-consult-consent" className="text-[11px] text-emerald-950 font-medium leading-relaxed cursor-pointer">
                    <span className="font-bold">Patient Consent Declaration:</span> I hereby grant consent to <span className="font-bold">Dr. {instantDoctor.name}</span> to access my {instantReportScope === "all" ? "complete medical history and diagnostic reports" : `${instantSelectedReportIds.length} selected report(s)`} strictly for the purpose of <span className="font-bold">Instant Telehealth Consultation & Clinical Evaluation</span> under NMC Telemedicine Practice Guidelines.
                  </label>
                </div>
              )}
            </div>

          </div>

          {/* Footer */}
          <div className="px-6 py-4 bg-slate-50/80 border-t border-slate-100 flex items-center justify-between gap-3">
            <div className="flex items-center gap-1.5 text-[11px] text-slate-500 font-medium">
              <ShieldCheck className="h-4 w-4 text-emerald-500" />
              <span>Direct, end-to-end encrypted video call</span>
            </div>

            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                className="rounded-xl border-slate-200 text-slate-600 font-bold text-xs h-10 px-4 hover:bg-slate-100"
                onClick={() => setOpenInstantModal(false)}
              >
                Cancel
              </Button>
              <Button
                onClick={handleStartInstantCall}
                disabled={instantCallStarting || !instantDoctor || (instantReportScope !== "none" && !instantConsentGranted)}
                className="bg-gradient-to-r from-emerald-500 to-teal-600 hover:opacity-95 text-white font-bold rounded-xl shadow-md h-10 px-5 text-xs flex items-center gap-2"
              >
                {instantCallStarting ? (
                  <>
                    <RefreshCcw className="h-3.5 w-3.5 animate-spin" />
                    <span>Connecting Doctor...</span>
                  </>
                ) : (
                  <>
                    <PhoneCall className="h-4 w-4" />
                    <span>Start Direct Call Now</span>
                  </>
                )}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Device & Hardware Permissions Setup Modal */}
      <DevicePermissionsModal
        open={permissionModalOpen}
        onOpenChange={setPermissionModalOpen}
      />

    </div>
  );
};

export default Consultations;
