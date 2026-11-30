import { useState, useEffect, useCallback } from "react";

/**
 * Reusable hook to manage OTP resend cooldown timer and resend attempt limits.
 * ABDM requires a 60-second cooldown and a maximum of 2 resends per OTP session.
 */
export const useOtpTimer = (initialSeconds = 60, maxResends = 2) => {
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [isActive, setIsActive] = useState(false);
  const [resendCount, setResendCount] = useState(0);

  const start = useCallback(() => {
    setSecondsLeft(initialSeconds);
    setIsActive(true);
  }, [initialSeconds]);

  const recordResend = useCallback(() => {
    setResendCount((prev) => prev + 1);
    setSecondsLeft(initialSeconds);
    setIsActive(true);
  }, [initialSeconds]);

  const reset = useCallback(() => {
    setSecondsLeft(0);
    setIsActive(false);
    setResendCount(0);
  }, []);

  useEffect(() => {
    if (!isActive || secondsLeft <= 0) {
      if (secondsLeft <= 0) setIsActive(false);
      return;
    }

    const timer = setInterval(() => {
      setSecondsLeft((prev) => prev - 1);
    }, 1000);

    return () => clearInterval(timer);
  }, [isActive, secondsLeft]);

  const hasReachedLimit = resendCount >= maxResends;
  const canResend = !isActive && !hasReachedLimit;

  return {
    secondsLeft,
    isActive,
    resendCount,
    maxResends,
    canResend,
    hasReachedLimit,
    start,
    recordResend,
    reset,
  };
};

export default useOtpTimer;
