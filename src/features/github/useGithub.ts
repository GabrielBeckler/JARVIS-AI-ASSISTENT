import { useCallback, useEffect, useRef, useState } from "react";
import {
  githubCancel,
  githubConnect,
  githubConnection,
  githubDisconnect,
  githubError,
  githubPoll,
  type GithubConnection,
  type GithubDevice,
} from "./githubService";

export function useGithub() {
  const [connection, setConnection] = useState<GithubConnection>();
  const [device, setDevice] = useState<GithubDevice>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const loaded = useRef(false);
  const locked = useRef(false);
  const generation = useRef(0);

  const perform = useCallback(async (action: () => Promise<void>) => {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (failure) {
      setError(githubError(failure));
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }, []);

  const load = useCallback(
    (verify = false) => {
      if (!verify && loaded.current) return;
      return perform(async () => {
        setConnection(await githubConnection(verify));
        loaded.current = true;
      });
    },
    [perform],
  );

  useEffect(() => {
    if (!device) return;
    const attempt = generation.current;
    let timer: number | undefined;
    const schedule = (seconds: number) => {
      // Check expiry at the deadline, even when the server raised the polling interval.
      const remaining = Math.max(0, device.expiresAt - Date.now());
      timer = window.setTimeout(
        () => void poll(),
        Math.min(seconds * 1000, remaining),
      );
    };
    const poll = async () => {
      try {
        const result = await githubPoll();
        if (attempt !== generation.current) return;
        if (result.status === "pending") {
          schedule(result.retryAfter);
          return;
        }
        loaded.current = true;
        setConnection(result.connection);
        setDevice(undefined);
      } catch (failure) {
        if (attempt !== generation.current) return;
        setError(githubError(failure));
        setDevice(undefined);
      }
    };
    schedule(device.retryAfter);
    return () => window.clearTimeout(timer);
  }, [device]);

  return {
    connection,
    device,
    busy,
    error,
    load,
    setError,
    connect: (clientId: string) =>
      perform(async () => {
        generation.current++;
        setDevice(await githubConnect(clientId));
      }),
    cancel: () =>
      perform(async () => {
        generation.current++;
        setDevice(undefined);
        await githubCancel();
        // A successful authorization may have arrived just before cancellation.
        setConnection(await githubConnection());
        loaded.current = true;
      }),
    disconnect: () =>
      perform(async () => {
        generation.current++;
        setDevice(undefined);
        setConnection(await githubDisconnect());
        loaded.current = true;
      }),
  };
}
