import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { apiFetch } from "../api/client.js";

const STORAGE_KEY = "icc_active_workspace_slug";

const WorkspaceContext = createContext(null);

export function WorkspaceProvider({ children }) {
  const [workspaces, setWorkspaces] = useState([]);
  const [activeSlug, setActiveSlug] = useState(() =>
    localStorage.getItem(STORAGE_KEY)
  );
  const [loadingWorkspaces, setLoadingWorkspaces] = useState(false);

  const setActiveWorkspaceSlug = useCallback((slug) => {
    setActiveSlug(slug || null);
    if (slug) {
      localStorage.setItem(STORAGE_KEY, slug);
    } else {
      localStorage.removeItem(STORAGE_KEY);
    }
  }, []);

  const refreshWorkspaces = useCallback(async () => {
    setLoadingWorkspaces(true);
    try {
      const { ok, status, data } = await apiFetch("/workspaces/");
      if (!ok) {
        if (status === 401 || status === 403) {
          setWorkspaces([]);
          setActiveWorkspaceSlug(null);
        }
        return [];
      }

      const safeList = Array.isArray(data) ? data : [];
      setWorkspaces(safeList);

      const saved = localStorage.getItem(STORAGE_KEY);
      const valid =
        safeList.find((w) => w.slug === saved) ?? safeList[0] ?? null;

      if (valid) {
        setActiveWorkspaceSlug(valid.slug);
      } else {
        setActiveWorkspaceSlug(null);
      }
      return safeList;
    } catch {
      setWorkspaces([]);
      return [];
    } finally {
      setLoadingWorkspaces(false);
    }
  }, [setActiveWorkspaceSlug]);

  const clearWorkspaces = useCallback(() => {
    setWorkspaces([]);
    setActiveWorkspaceSlug(null);
  }, [setActiveWorkspaceSlug]);

  useEffect(() => {
    refreshWorkspaces();
  }, [refreshWorkspaces]);

  const activeWorkspace = useMemo(
    () => workspaces.find((w) => w.slug === activeSlug) ?? null,
    [workspaces, activeSlug]
  );

  const value = useMemo(
    () => ({
      workspaces,
      activeWorkspace,
      activeSlug: activeWorkspace?.slug ?? null,
      workspaceRole: (activeWorkspace?.role || "").toUpperCase(),
      loadingWorkspaces,
      setActiveWorkspaceSlug,
      refreshWorkspaces,
      clearWorkspaces,
    }),
    [
      workspaces,
      activeWorkspace,
      loadingWorkspaces,
      setActiveWorkspaceSlug,
      refreshWorkspaces,
      clearWorkspaces,
    ]
  );

  return (
    <WorkspaceContext.Provider value={value}>
      {children}
    </WorkspaceContext.Provider>
  );
}

export function useWorkspace() {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) {
    throw new Error("useWorkspace must be used inside WorkspaceProvider");
  }
  return ctx;
}