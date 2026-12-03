import { ChallengeRecord } from "../../app/api/challenges/route";

export interface InvitedRival {
  id: string;
  name: string;
  mins: number;
}

export interface IncomingChallenge {
  id?: string;
  amount: number;
  from: string;
}

export const INVITED_RIVAL_STORAGE_KEY = "dnd_invited_rival";
export const INCOMING_CHALLENGE_STORAGE_KEY = "dnd_incoming_challenge";
export const INVITE_UPDATED_EVENT = "dnd_invite_updated";

function dispatchInviteUpdated() {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(INVITE_UPDATED_EVENT));
}

export function getStoredInvitedRival(): InvitedRival | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = sessionStorage.getItem(INVITED_RIVAL_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as InvitedRival) : null;
  } catch {
    return null;
  }
}

export function setStoredInvitedRival(rival: InvitedRival | null): void {
  if (typeof window === "undefined") return;
  try {
    if (rival) {
      sessionStorage.setItem(INVITED_RIVAL_STORAGE_KEY, JSON.stringify(rival));
    } else {
      sessionStorage.removeItem(INVITED_RIVAL_STORAGE_KEY);
    }
  } catch {}
  dispatchInviteUpdated();
}

export function getStoredIncomingChallenge(): IncomingChallenge | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = sessionStorage.getItem(INCOMING_CHALLENGE_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as IncomingChallenge) : null;
  } catch {
    return null;
  }
}

export function setStoredIncomingChallenge(challenge: IncomingChallenge | null): void {
  if (typeof window === "undefined") return;
  try {
    if (challenge) {
      sessionStorage.setItem(INCOMING_CHALLENGE_STORAGE_KEY, JSON.stringify(challenge));
    } else {
      sessionStorage.removeItem(INCOMING_CHALLENGE_STORAGE_KEY);
    }
  } catch {}
  dispatchInviteUpdated();
}

/**
 * Reads race / challenge deep-link query params from the URL once, persists them
 * to sessionStorage so all components stay in sync, and cleans the URL.
 */
export async function consumeInviteParamsFromUrl(): Promise<void> {
  if (typeof window === "undefined") return;

  const url = new URL(window.location.href);
  let mutatedUrl = false;

  const raceName = url.searchParams.get("raceName");
  const rivalId = url.searchParams.get("rivalId") || "";
  const raceMins = Number(url.searchParams.get("raceMins"));

  if (raceName) {
    const rivalObj: InvitedRival = {
      id: rivalId,
      name: raceName,
      mins: Math.max(25, raceMins || 25),
    };
    setStoredInvitedRival(rivalObj);
    url.searchParams.delete("rivalId");
    url.searchParams.delete("raceName");
    url.searchParams.delete("raceMins");
    mutatedUrl = true;
  }

  const challengeId = url.searchParams.get("challengeId");
  const amount = Number(url.searchParams.get("challenge"));
  const from = url.searchParams.get("from");

  if (challengeId || (amount > 0 && from)) {
    const fallbackChallenge: IncomingChallenge = {
      id: challengeId || undefined,
      amount: amount > 0 ? amount : 50,
      from: from || "A friend",
    };
    setStoredIncomingChallenge(fallbackChallenge);

    url.searchParams.delete("challengeId");
    url.searchParams.delete("challenge");
    url.searchParams.delete("from");
    mutatedUrl = true;

    if (mutatedUrl) {
      window.history.replaceState({}, "", url.pathname + url.search + url.hash);
      mutatedUrl = false;
    }

    if (challengeId) {
      try {
        const res = await fetch(`/api/challenges?id=${encodeURIComponent(challengeId)}`);
        if (res.ok) {
          const data = (await res.json()) as { success?: boolean; challenge?: ChallengeRecord };
          if (data?.success && data.challenge) {
            setStoredIncomingChallenge({
              id: data.challenge.id,
              amount: data.challenge.betXp,
              from: data.challenge.challengerName,
            });
          }
        }
      } catch {}
    }
  }

  if (mutatedUrl) {
    window.history.replaceState({}, "", url.pathname + url.search + url.hash);
  }
}
