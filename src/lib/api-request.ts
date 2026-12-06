import axios, { AxiosRequestConfig, AxiosResponse } from "axios";
import { API_BASE_URL } from "./api-config";

interface ApiRequestConfig extends AxiosRequestConfig {
  requiresAuth?: boolean;
  silent?: boolean;
}

axios.defaults.withCredentials = true;

/* =========================================================
   🔐 TOKEN HELPERS
   ========================================================= */
export const getAuthToken = (): string | null => localStorage.getItem("authToken");
export const getRefreshToken = (): string | null => localStorage.getItem("refreshToken");

export const setAuthToken = (token: string): void => localStorage.setItem("authToken", token);
export const setRefreshToken = (token: string): void => localStorage.setItem("refreshToken", token);

export const clearAuthToken = (): void => {
  localStorage.removeItem("authToken");
  localStorage.removeItem("refreshToken");
  localStorage.removeItem("userRole");
  localStorage.removeItem("userEmail");
  localStorage.removeItem("apiBaseUrl");
};

/* =========================================================
   🔁 REFRESH TOKEN HANDLING  (uses /api/auth/issue-token)
   ========================================================= */
let isRefreshing = false;
let refreshSubscribers: ((token: string) => void)[] = [];

const onRefreshed = (token: string) => {
  refreshSubscribers.forEach((cb) => cb(token));
  refreshSubscribers = [];
};

const subscribeTokenRefresh = (cb: (token: string) => void) => {
  refreshSubscribers.push(cb);
};

export const refreshAuthToken = async (): Promise<string> => {
  const accessToken = getAuthToken();
  const refreshToken = getRefreshToken();
  if (!accessToken || !refreshToken) throw new Error("Missing tokens");

  if (isRefreshing) {
    return new Promise((resolve) => subscribeTokenRefresh(resolve));
  }

  isRefreshing = true;
  try {

    const response = await axios.get(`${API_BASE_URL}/api/auth/issue-token`, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "X-Refresh-Token": `Bearer ${refreshToken}`,
        "ngrok-skip-browser-warning": "true", // 👈 skip ngrok warning page
      },
      withCredentials: true,
    });

    const newToken = response.data?.token || response.data?.accessToken;
    const newRefresh = response.data?.refreshToken || refreshToken;

    if (!newToken) throw new Error("No token returned by /issue-token");

    setAuthToken(newToken);
    setRefreshToken(newRefresh);

    onRefreshed(newToken);
    return newToken;
  } catch (err) {
    clearAuthToken();
    window.location.href = "/login";
    throw err;
  } finally {
    isRefreshing = false;
  }
};

/* =========================================================
   🌐 MAIN REQUEST HANDLER
   ========================================================= */
export const apiRequest = async <T = any>(
  endpoint: string,
  config: ApiRequestConfig = {}
): Promise<T> => {
  const { requiresAuth = true, silent: _silent, headers = {}, ...restConfig } = config;
  const token = getAuthToken();

  const activeBaseUrl = restConfig.baseURL || localStorage.getItem("apiBaseUrl") || API_BASE_URL;

  const requestConfig: AxiosRequestConfig = {
    baseURL: activeBaseUrl,
    url: endpoint,
    method: restConfig.method || "GET",
    data: restConfig.data || {},
    params: restConfig.params || {},
    timeout: 15000,
    withCredentials: true,
    headers: {
      "Content-Type": "application/json",
      "ngrok-skip-browser-warning": "true", // 👈 critical for all requests
      ...(requiresAuth && token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
  };

  try {
    const response: AxiosResponse<T> = await axios(requestConfig);
    return response.data;
  } catch (error: any) {
    if (axios.isAxiosError(error)) {
      const status = error.response?.status;
      const data = error.response?.data;
      const message = (typeof data?.error === "string" ? data.error : null) || data?.message || error.message;

      /* 401 Handling → refresh token flow */
      if (status === 401 && requiresAuth) {
        try {
          const newToken = await refreshAuthToken();

          // Retry original request with new token
          requestConfig.headers = {
            ...requestConfig.headers,
            Authorization: `Bearer ${newToken}`,
          };
          const retryResponse: AxiosResponse<T> = await axios(requestConfig);
          return retryResponse.data;
        } catch {
          throw new Error("Session expired. Please log in again.");
        }
      }

      if (error.code === "ERR_NETWORK") {
        throw new Error("Network error. Please check server connection.");
      }

      throw new Error(message);
    }

    throw error;
  }
};
