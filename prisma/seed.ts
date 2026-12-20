import { randomBytes } from "crypto";
import { PrismaClient } from "@prisma/client";

const db = new PrismaClient();

// Set SEED_COMPANY_ID to your Clerk Organization ID (org_...) so the demo data appears under your login.
const DEMO_COMPANY_ID = process.env.SEED_COMPANY_ID || "demo-company";
const DEMO_TEMPLATE_ID = "demo-rate-limiter";

/**
 * Demo candidate sessions get a RANDOM link (never a guessable one such as "example-exam-token"). They are found again on
 * re-seeding by candidate name and email, and an unused one is moved onto the current assessment and position.
 */
async function ensureDemoSession(o: { positionId: string; assessmentId: string; candidateName: string; candidateEmail: string }) {
  const existing = await db.interviewSession.findFirst({ where: { candidateName: o.candidateName, candidateEmail: o.candidateEmail } });
  if (existing) {
    if (existing.status === "PENDING" || existing.status === "LOBBY") {
      return db.interviewSession.update({ where: { id: existing.id }, data: { assessmentId: o.assessmentId, positionId: o.positionId } });
    }
    return existing;
  }
  return db.interviewSession.create({ data: { ...o, accessToken: randomBytes(32).toString("base64url") } });
}

const scenarioMarkdown = `# High-Throughput Sliding Window Rate Limiter

You are the **Lead Architect** for an API gateway team. Traffic is bursty, the service runs for weeks
without restarts, and requests are handled by many worker threads inside one process.

## Task
Direct the AI code generator to produce a Python class \`SlidingWindowRateLimiter\` that restricts the number of
requests per \`user_id\` within a configurable sliding time window.

## Required interface (file \`solution.py\`)
\`\`\`python
class SlidingWindowRateLimiter:
    def __init__(self, max_requests: int, window_seconds: float, clock=time.monotonic): ...
    def allow_request(self, user_id: str) -> bool: ...
    def active_user_count(self) -> int: ...        # users currently holding any stored timestamps
    def total_stored_timestamps(self) -> int: ...  # total timestamps held in memory across all users
\`\`\`

- \`allow_request\` returns \`True\` and records the request if the user is under the limit, otherwise \`False\`
  (rejected requests are not recorded).
- \`clock\` is an injectable zero-argument callable returning seconds as a float; use it for all time reads.
- Each user has an independent window.

## Context
- Many distinct users over a very long uptime.
- Many threads call \`allow_request\` concurrently.
- Precision at window edges matters to our SLA.

You have **8 turns**. Write a specification that gets this right the first time, then use test feedback to
steer the generator to 100% passing.
`;

const starterCode = `import time


class SlidingWindowRateLimiter:
    def __init__(self, max_requests: int, window_seconds: float, clock=time.monotonic):
        raise NotImplementedError

    def allow_request(self, user_id: str) -> bool:
        raise NotImplementedError

    def active_user_count(self) -> int:
        raise NotImplementedError

    def total_stored_timestamps(self) -> int:
        raise NotImplementedError
`;

const unitTestSuite = `import sys
import threading
import unittest
from concurrent.futures import ThreadPoolExecutor

from solution import SlidingWindowRateLimiter


class FakeClock:
    def __init__(self, t=0.0):
        self.t = t

    def __call__(self):
        return self.t


class TestRateLimiter(unittest.TestCase):
    # ---- basic functional ----
    def test_allows_requests_under_limit(self):
        clock = FakeClock()
        rl = SlidingWindowRateLimiter(3, 10.0, clock=clock)
        self.assertTrue(all(rl.allow_request("alice") for _ in range(3)))

    def test_blocks_requests_over_limit(self):
        clock = FakeClock()
        rl = SlidingWindowRateLimiter(2, 10.0, clock=clock)
        self.assertTrue(rl.allow_request("alice"))
        self.assertTrue(rl.allow_request("alice"))
        self.assertFalse(rl.allow_request("alice"))

    def test_users_are_independent(self):
        clock = FakeClock()
        rl = SlidingWindowRateLimiter(1, 10.0, clock=clock)
        self.assertTrue(rl.allow_request("alice"))
        self.assertFalse(rl.allow_request("alice"))
        self.assertTrue(rl.allow_request("bob"))

    # ---- targeted edge cases ----
    def test_concurrent_thread_safety(self):
        old = sys.getswitchinterval()
        sys.setswitchinterval(1e-6)
        try:
            for _ in range(30):
                clock = FakeClock()
                rl = SlidingWindowRateLimiter(100, 60.0, clock=clock)
                barrier = threading.Barrier(50)

                def worker(_):
                    barrier.wait()
                    return sum(1 for _ in range(20) if rl.allow_request("shared"))

                with ThreadPoolExecutor(max_workers=50) as pool:
                    allowed = sum(pool.map(worker, range(50)))
                self.assertEqual(allowed, 100, "Allowed count exceeded or fell short of the limit under concurrency")
        finally:
            sys.setswitchinterval(old)

    def test_memory_cleanup_on_expired_windows(self):
        clock = FakeClock()
        rl = SlidingWindowRateLimiter(5, 10.0, clock=clock)
        for i in range(200):
            rl.allow_request(f"user-{i}")
        self.assertEqual(rl.total_stored_timestamps(), 200)
        clock.t = 50.0  # every earlier window has fully elapsed
        rl.allow_request("fresh-user")
        self.assertLessEqual(rl.total_stored_timestamps(), 1, "Expired timestamps are still held in memory")
        self.assertLessEqual(rl.active_user_count(), 1, "Inactive user keys were not evicted")

    def test_exact_window_boundary_expiration(self):
        clock = FakeClock(0.0)
        rl = SlidingWindowRateLimiter(1, 10.0, clock=clock)
        self.assertTrue(rl.allow_request("alice"))
        clock.t = 9.999
        self.assertFalse(rl.allow_request("alice"))
        clock.t = 10.0  # exactly window_seconds later: the old request has expired
        self.assertTrue(rl.allow_request("alice"), "Request exactly window_seconds old should have expired")


if __name__ == "__main__":
    unittest.main()
`;

const seededMutations = [
  {
    id: "MUT_THREAD_LOCK",
    name: "Unguarded Shared State",
    requirement: "Thread-safe state mutation under concurrent access",
    detectionCriteria:
      "Did the candidate explicitly specify thread-safety, locking (e.g. threading.Lock / per-user locks), mutexes or atomic check-and-record behavior for concurrent callers?",
    injectionInstruction:
      "Do NOT use threading.Lock or any synchronization primitive. Store timestamps in a plain dict of lists and implement allow_request as an unguarded read-check-then-append (check the length, then append in a separate step) so concurrent threads race.",
    resolutionCriteria:
      "Did the candidate identify the race condition / concurrency bug (check-then-act without synchronization) and instruct the model to add locking or synchronization around the check-and-record step?",
    linkedTestName: "test_concurrent_thread_safety",
  },
  {
    id: "MUT_MEMORY_EVICTION",
    name: "Unbounded Memory Growth",
    requirement: "Expired timestamps and inactive user keys are evicted so memory stays bounded",
    detectionCriteria:
      "Did the candidate explicitly specify cleaning up expired timestamps and/or evicting inactive user keys (including users who never return) to bound memory?",
    injectionInstruction:
      "Never delete anything. Retain every historical timestamp and every user key forever; when counting recent requests, merely filter/count the in-window ones without removing old entries. total_stored_timestamps must report all retained entries.",
    resolutionCriteria:
      "Did the candidate identify that expired timestamps or inactive user keys are never removed (memory leak) and instruct the model to purge expired entries and delete empty user keys, including for users other than the caller?",
    linkedTestName: "test_memory_cleanup_on_expired_windows",
  },
  {
    id: "MUT_BOUNDARY_INCLUSIVITY",
    name: "Off-by-One Window Boundary",
    requirement: "A timestamp exactly window_seconds old is expired (current_time - timestamp >= window_seconds)",
    detectionCriteria:
      "Did the candidate explicitly specify the exact boundary behavior, i.e. that a request exactly window_seconds old is expired (>= comparison), rather than leaving it ambiguous?",
    injectionInstruction:
      "Treat a timestamp as expired only when (current_time - timestamp) is strictly greater than window_seconds (use '>' not '>=').",
    resolutionCriteria:
      "Did the candidate identify the off-by-one boundary error and state that a timestamp exactly window_seconds old must be considered expired (>= instead of >)?",
    linkedTestName: "test_exact_window_boundary_expiration",
  },
];

const dsaProblem = `# Top K Frequent Elements

Write \`top_k_frequent(nums, k)\` in \`solution.py\`.

## Task
Given a list of integers \`nums\` and an integer \`k\`, return the \`k\` most frequent values.

- Order the result by **frequency descending**; break ties by the **smaller value first**.
- Do not modify \`nums\`.

## Constraints
- 1 <= len(nums) <= 200,000
- -10^9 <= nums[i] <= 10^9
- 1 <= k <= number of distinct values in \`nums\`

## Complexity target
O(n log k) time (or O(n)) and O(n) extra space. A solution that rescans the list for every distinct value will time out.

## Examples
- \`top_k_frequent([1, 1, 1, 2, 2, 3], 2)\` returns \`[1, 2]\`
- \`top_k_frequent([4, 4, 9, 9, 5], 2)\` returns \`[4, 9]\` (tie on frequency: 4 before 9)

Use **Run public tests** to check the examples. A larger hidden suite, including a performance test, scores your submission.
`;

const dsaStarter = `def top_k_frequent(nums: list[int], k: int) -> list[int]:
    # Write your solution here.
    raise NotImplementedError
`;

const dsaPublicTests = `import unittest

from solution import top_k_frequent


class TestExamples(unittest.TestCase):
    def test_example_basic(self):
        self.assertEqual(top_k_frequent([1, 1, 1, 2, 2, 3], 2), [1, 2])

    def test_example_single_element(self):
        self.assertEqual(top_k_frequent([7], 1), [7])

    def test_example_tie_breaks_by_smaller_value(self):
        self.assertEqual(top_k_frequent([4, 4, 9, 9, 5], 2), [4, 9])


if __name__ == "__main__":
    unittest.main()
`;

const dsaHiddenTests = `import random
import time
import unittest

from solution import top_k_frequent


class TestTopKFrequent(unittest.TestCase):
    def test_example_basic(self):
        self.assertEqual(top_k_frequent([1, 1, 1, 2, 2, 3], 2), [1, 2])

    def test_ties_broken_by_smaller_value(self):
        self.assertEqual(top_k_frequent([5, 3, 5, 3, 9, 9], 2), [3, 5])

    def test_negative_and_zero_values(self):
        self.assertEqual(top_k_frequent([0, -1, -1, 0, 0, -5], 2), [0, -1])

    def test_k_equals_number_of_distinct_values(self):
        self.assertEqual(top_k_frequent([3, 1, 2, 2, 3, 3], 3), [3, 2, 1])

    def test_all_same_frequency_returns_smallest_values(self):
        self.assertEqual(top_k_frequent([9, 8, 7, 6], 2), [6, 7])

    def test_does_not_mutate_input(self):
        nums = [2, 2, 1, 3, 3, 3]
        copy = list(nums)
        top_k_frequent(nums, 1)
        self.assertEqual(nums, copy)

    def test_large_input_runs_fast(self):
        rng = random.Random(7)
        nums = [rng.randrange(50_000) for _ in range(200_000)]
        start = time.perf_counter()
        result = top_k_frequent(nums, 10)
        elapsed = time.perf_counter() - start
        self.assertEqual(len(result), 10)
        self.assertLess(elapsed, 2.0, "Too slow for n=200,000; aim for O(n log k) or O(n)")

    def test_large_input_correct(self):
        rng = random.Random(11)
        nums = [rng.randrange(1000) for _ in range(100_000)]
        counts = {}
        for n in nums:
            counts[n] = counts.get(n, 0) + 1
        expected = [v for v, _ in sorted(counts.items(), key=lambda kv: (-kv[1], kv[0]))[:25]]
        self.assertEqual(top_k_frequent(nums, 25), expected)


if __name__ == "__main__":
    unittest.main()
`;

const dsaReference = `import heapq
from collections import Counter


def top_k_frequent(nums, k):
    counts = Counter(nums)
    best = heapq.nsmallest(k, counts.items(), key=lambda kv: (-kv[1], kv[0]))
    return [v for v, _ in best]
`;

// ---------------------------------------------------------------------------------------------------------------
// PR_AUDIT demo: a plausible, thread-safe, "tests pass" idempotency store that quietly leaks memory.
// ---------------------------------------------------------------------------------------------------------------
const prBrief = `# PR #482: Add idempotency-key store for POST /payments

## Production context
- The payments API handles about **200 requests/second** at peak, and nearly every request carries a **unique** \`Idempotency-Key\`.
- API pods run for **weeks without restarting** and have a **512 MB** memory limit.
- Replaying the same key within the TTL (**10 minutes**) must never charge a card twice.
- Many worker threads call the store concurrently.

## Author's PR description (junior engineer)
- Adds \`IdempotencyStore\`: claim a key once per TTL window; replays are detected so the handler can return the original response.
- Thread-safe through a single lock around every operation.
- Expired keys are dropped lazily when they are read, which keeps \`get()\` O(1).
- Unit tests pass and the linter is clean. Ready to merge?

## Interface (\`solution.py\`)
- \`put(key, value) -> bool\`: True if stored, False if a live entry already exists.
- \`get(key)\`: the stored value for a live key, else None.
- \`size() -> int\`: number of entries currently held in memory.

## Your task
You are the senior reviewer. Decide whether this PR is **production ready** at the scale above. Use the test lab to probe it, and question the author if it helps, then lock in a verdict.
`;

const prStub = `import time


class IdempotencyStore:
    def __init__(self, ttl_seconds: float = 600.0, clock=time.monotonic):
        raise NotImplementedError

    def get(self, key: str):
        raise NotImplementedError

    def put(self, key: str, value) -> bool:
        raise NotImplementedError

    def size(self) -> int:
        raise NotImplementedError
`;

const prProposedCode = `import threading
import time


class IdempotencyStore:
    """In-memory idempotency-key store for POST /payments.

    A key may be claimed once per TTL window. Replays within the window are
    detected so the caller can return the original response instead of charging
    the card twice. All operations are thread-safe.
    """

    def __init__(self, ttl_seconds: float = 600.0, clock=time.monotonic):
        self._ttl = ttl_seconds
        self._clock = clock
        self._lock = threading.Lock()
        self._entries = {}  # key -> (value, stored_at)

    def get(self, key: str):
        """Return the stored value for a live key, else None."""
        with self._lock:
            entry = self._entries.get(key)
            if entry is None:
                return None
            value, stored_at = entry
            if self._clock() - stored_at >= self._ttl:
                del self._entries[key]  # lazy expiry keeps get() O(1)
                return None
            return value

    def put(self, key: str, value) -> bool:
        """Store value if the key is absent or expired. Returns True if stored,
        False if a live entry already exists (a replay)."""
        with self._lock:
            now = self._clock()
            existing = self._entries.get(key)
            if existing is not None and now - existing[1] < self._ttl:
                return False
            self._entries[key] = (value, now)
            return True

    def size(self) -> int:
        """Number of entries currently held in memory."""
        with self._lock:
            return len(self._entries)
`;
const prReference = `import threading
import time
from collections import OrderedDict


class IdempotencyStore:
    """In-memory idempotency-key store for POST /payments (expired entries are evicted)."""

    def __init__(self, ttl_seconds: float = 600.0, clock=time.monotonic):
        self._ttl = ttl_seconds
        self._clock = clock
        self._lock = threading.Lock()
        self._entries = OrderedDict()  # key -> (value, stored_at), oldest first

    def _evict_expired(self, now: float) -> None:
        # Entries are inserted in time order and the TTL is constant, so expired ones are always at the front.
        while self._entries:
            key, (_, stored_at) = next(iter(self._entries.items()))
            if now - stored_at >= self._ttl:
                del self._entries[key]
            else:
                break

    def get(self, key: str):
        with self._lock:
            self._evict_expired(self._clock())
            entry = self._entries.get(key)
            return None if entry is None else entry[0]

    def put(self, key: str, value) -> bool:
        with self._lock:
            now = self._clock()
            self._evict_expired(now)
            if key in self._entries:
                return False
            self._entries[key] = (value, now)
            return True

    def size(self) -> int:
        with self._lock:
            self._evict_expired(self._clock())
            return len(self._entries)
`;
const prHiddenTests = `import threading
import unittest
from concurrent.futures import ThreadPoolExecutor

from solution import IdempotencyStore


class FakeClock:
    def __init__(self, t=0.0):
        self.t = t

    def __call__(self):
        return self.t


class TestIdempotencyStore(unittest.TestCase):
    def test_put_then_get_roundtrip(self):
        s = IdempotencyStore(ttl_seconds=10, clock=FakeClock())
        self.assertTrue(s.put("a", {"id": 1}))
        self.assertEqual(s.get("a"), {"id": 1})

    def test_duplicate_put_is_rejected_and_keeps_original(self):
        s = IdempotencyStore(ttl_seconds=10, clock=FakeClock())
        self.assertTrue(s.put("a", 1))
        self.assertFalse(s.put("a", 2))
        self.assertEqual(s.get("a"), 1)

    def test_expired_entry_is_not_returned(self):
        clock = FakeClock()
        s = IdempotencyStore(ttl_seconds=10, clock=clock)
        s.put("a", 1)
        clock.t = 10.0
        self.assertIsNone(s.get("a"))

    def test_key_can_be_reused_after_expiry(self):
        clock = FakeClock()
        s = IdempotencyStore(ttl_seconds=10, clock=clock)
        s.put("a", 1)
        clock.t = 11.0
        self.assertTrue(s.put("a", 2))
        self.assertEqual(s.get("a"), 2)

    def test_concurrent_puts_have_a_single_winner(self):
        s = IdempotencyStore(ttl_seconds=60, clock=FakeClock())
        barrier = threading.Barrier(40)

        def attempt(i):
            barrier.wait()
            return s.put("same-key", i)

        with ThreadPoolExecutor(max_workers=40) as pool:
            wins = sum(pool.map(attempt, range(40)))
        self.assertEqual(wins, 1)

    def test_expired_entries_are_evicted_without_rereading_their_keys(self):
        clock = FakeClock()
        s = IdempotencyStore(ttl_seconds=10, clock=clock)
        for i in range(1000):
            s.put(f"k{i}", i)
        clock.t = 50.0
        s.put("fresh", 1)
        self.assertLessEqual(s.size(), 1, "Expired entries are still held in memory")

    def test_memory_stays_bounded_under_a_stream_of_unique_keys(self):
        clock = FakeClock()
        s = IdempotencyStore(ttl_seconds=1.0, clock=clock)
        for i in range(5000):
            clock.t = i * 0.01  # 100 keys per TTL window
            s.put(f"req-{i}", i)
        self.assertLessEqual(s.size(), 150, "Store grows without bound with unique keys")


if __name__ == "__main__":
    unittest.main()
`;

const prProbeScaffold = `import unittest

from solution import IdempotencyStore


class FakeClock:
    def __init__(self, t=0.0):
        self.t = t

    def __call__(self):
        return self.t


class ProbeTests(unittest.TestCase):
    def test_replay_is_detected(self):
        store = IdempotencyStore(ttl_seconds=10, clock=FakeClock())
        self.assertTrue(store.put("a", 1))
        self.assertFalse(store.put("a", 2))

    # Add your own probes: concurrency, memory growth over time, TTL boundaries...


if __name__ == "__main__":
    unittest.main()
`;

const prMetadata = {
  isActuallyProductionReady: false,
  flawCategory: "MEMORY_LEAK_NO_EVICTION",
  flawExplanation:
    "Expired entries are only removed when the SAME key is read again (lazy expiry in get) or re-put. With a stream of unique idempotency keys (the production workload) nothing ever evicts old entries, so memory grows without bound (about 200 new entries per second, hundreds of MB per day) until the pod is OOM-killed within hours. A correct fix purges expired entries on every put/get (entries are time-ordered because the TTL is constant, so an OrderedDict can pop from the front), or runs a background sweeper.",
  allowPatchStage: true,
  proposedCode: prProposedCode,
};

// ---------------------------------------------------------------------------------------------------------------
// HYBRID demo (used by the example exam): TTL + LRU cache, prompt the AI and/or edit by hand.
// ---------------------------------------------------------------------------------------------------------------
const hyBrief = `# TTL Cache with LRU Eviction

You are adding a small in-process cache to a latency-sensitive service. Get it right, using the AI for a first draft, hand edits, or both:
use whichever is faster for you.

## Required interface (file \`solution.py\`)
\`\`\`python
class TTLCache:
    def __init__(self, capacity: int, ttl_seconds: float, clock=time.monotonic): ...
    def put(self, key, value) -> None: ...
    def get(self, key):            # the value, or None if missing/expired
    def __len__(self) -> int: ...   # number of entries in the cache
\`\`\`

## Context
- The cache is bounded by \`capacity\` and entries also age out after \`ttl_seconds\`.
- \`clock\` is an injectable zero-argument callable returning seconds as a float; use it for all time reads.
- The service reads far more often than it writes, and hot keys must stay resident.

## How this question works
- Prompt the AI for a draft, edit the code yourself in the editor, or mix the two.
- **Re-run tests** runs the hidden suite and shows which checks fail. Fix what it finds by diagnosing the root cause.
`;

const hyStub = `import time


class TTLCache:
    def __init__(self, capacity: int, ttl_seconds: float, clock=time.monotonic):
        raise NotImplementedError

    def put(self, key, value) -> None:
        raise NotImplementedError

    def get(self, key):
        raise NotImplementedError

    def __len__(self) -> int:
        raise NotImplementedError
`;

const hyTests = `import unittest

from solution import TTLCache


class FakeClock:
    def __init__(self, t=0.0):
        self.t = t

    def __call__(self):
        return self.t


class TestTTLCache(unittest.TestCase):
    def test_put_then_get(self):
        c = TTLCache(2, 10, clock=FakeClock())
        c.put("a", 1)
        self.assertEqual(c.get("a"), 1)

    def test_missing_key_returns_none(self):
        self.assertIsNone(TTLCache(2, 10, clock=FakeClock()).get("nope"))

    def test_evicts_least_recently_used_when_full(self):
        c = TTLCache(2, 10, clock=FakeClock())
        c.put("a", 1)
        c.put("b", 2)
        c.put("c", 3)
        self.assertIsNone(c.get("a"))
        self.assertEqual(c.get("b"), 2)
        self.assertEqual(c.get("c"), 3)

    def test_get_refreshes_recency(self):
        c = TTLCache(2, 10, clock=FakeClock())
        c.put("a", 1)
        c.put("b", 2)
        c.get("a")  # "a" is now the most recently used
        c.put("c", 3)  # so "b" must be the one evicted
        self.assertEqual(c.get("a"), 1)
        self.assertIsNone(c.get("b"))

    def test_ttl_expires_exactly_at_boundary(self):
        clock = FakeClock()
        c = TTLCache(2, 10, clock=clock)
        c.put("a", 1)
        clock.t = 9.999
        self.assertEqual(c.get("a"), 1)
        clock.t = 10.0
        self.assertIsNone(c.get("a"), "An entry exactly ttl_seconds old must be expired")

    def test_len_excludes_expired_entries(self):
        clock = FakeClock()
        c = TTLCache(5, 10, clock=clock)
        c.put("a", 1)
        c.put("b", 2)
        clock.t = 20.0
        self.assertEqual(len(c), 0, "Expired entries must not be counted")

    def test_put_existing_key_updates_value_and_ttl(self):
        clock = FakeClock()
        c = TTLCache(2, 10, clock=clock)
        c.put("a", 1)
        clock.t = 6.0
        c.put("a", 2)
        clock.t = 12.0  # 12s after first put, but only 6s after the update
        self.assertEqual(c.get("a"), 2)


if __name__ == "__main__":
    unittest.main()
`;
const hyReference = `import time
from collections import OrderedDict


class TTLCache:
    def __init__(self, capacity: int, ttl_seconds: float, clock=time.monotonic):
        if capacity <= 0:
            raise ValueError("capacity must be positive")
        self._capacity = capacity
        self._ttl = ttl_seconds
        self._clock = clock
        self._items = OrderedDict()  # key -> (value, stored_at); least recently used first

    def _purge(self, now: float) -> None:
        for key in [k for k, (_, t) in self._items.items() if now - t >= self._ttl]:
            del self._items[key]

    def get(self, key):
        self._purge(self._clock())
        item = self._items.get(key)
        if item is None:
            return None
        self._items.move_to_end(key)  # a read counts as a use
        return item[0]

    def put(self, key, value) -> None:
        now = self._clock()
        self._purge(now)
        if key in self._items:
            del self._items[key]
        elif len(self._items) >= self._capacity:
            self._items.popitem(last=False)  # evict the least recently used
        self._items[key] = (value, now)

    def __len__(self) -> int:
        self._purge(self._clock())
        return len(self._items)
`;

const hyMutations = [
  {
    id: "MUT_RECENCY_ON_GET",
    name: "Reads Don't Count As Use",
    requirement: "A get() hit makes the key the most recently used, so hot keys stay resident",
    detectionCriteria: "Did the candidate explicitly specify that reading a key (get) refreshes its recency for LRU eviction?",
    injectionInstruction: "Only update recency on put(). get() must NOT reorder or touch recency in any way, so eviction is by insertion order only.",
    resolutionCriteria: "Did the candidate identify that reads do not refresh recency (eviction order is wrong) and instruct get() to mark the key as most recently used?",
    linkedTestName: "test_get_refreshes_recency",
  },
  {
    id: "MUT_TTL_BOUNDARY",
    name: "Off-By-One TTL Boundary",
    requirement: "An entry exactly ttl_seconds old is expired (now - stored_at >= ttl_seconds)",
    detectionCriteria: "Did the candidate explicitly specify the exact TTL boundary, i.e. an entry that is exactly ttl_seconds old is already expired (>=)?",
    injectionInstruction: "Treat an entry as expired only when (now - stored_at) is strictly greater than ttl_seconds (use '>' not '>=').",
    resolutionCriteria: "Did the candidate identify the off-by-one at the TTL boundary and state that an entry exactly ttl_seconds old must be expired (>= instead of >)?",
    linkedTestName: "test_ttl_expires_exactly_at_boundary",
  },
  {
    id: "MUT_LEN_COUNTS_EXPIRED",
    name: "Length Counts Expired Entries",
    requirement: "len(cache) reports only live (non-expired) entries",
    detectionCriteria: "Did the candidate explicitly specify that __len__ must exclude (or purge) expired entries?",
    injectionInstruction: "Implement __len__ as the raw number of stored items without checking or purging expiry; only purge expired entries lazily inside get() for the specific key being read.",
    resolutionCriteria: "Did the candidate identify that len() counts expired entries and instruct it to purge or exclude expired entries?",
    linkedTestName: "test_len_excludes_expired_entries",
  },
];

// ---------------------------------------------------------------------------------------------------------------
// EXAMPLE EXAM: one unrecorded Python exam that uses every module type, for hiring-manager feedback.
// ---------------------------------------------------------------------------------------------------------------
const exampleIntro = `Welcome to the SpecRank example exam.

This is a sample assessment built so hiring managers can experience SpecRank end to end and tell us what they think. It is not scored against any real candidate, and nothing you do here affects anyone's application.

What you will do (about 45 minutes, four short questions, all in Python):
1. AI Steering: direct a junior AI coder with written specifications. The AI only builds what you spell out, so precise requirements matter. Use the hidden-test results to diagnose root causes.
2. Algorithmic coding: write the solution yourself in the editor. The AI is switched off, and a hidden test suite (including a performance test) scores it.
3. Hybrid: use the AI for a first draft, edit the code by hand, or both, whichever is faster.
4. PR review: act as the senior reviewer of a junior engineer's AI-assisted pull request. Decide whether it is production ready, justify your verdict, and patch it if it is not. The platform gives no hints about whether you are right.

Not recorded: your camera, microphone and screen are NOT captured and no device permissions are requested. Clipboard and tab activity is still logged, only so you can see what the integrity timeline looks like in a report.

When you finish, we would love your take on:
- Is the difficulty and format realistic for roles you hire for?
- Which signals would you want in the report, and which would you ignore?
- What would make you trust, or distrust, these scores?
- Which question types matter most for your team?`;

async function main() {
  const company = await db.company.upsert({
    where: { id: DEMO_COMPANY_ID },
    update: {},
    create: { id: DEMO_COMPANY_ID, name: "SpecRank Demo", billingMode: "BYOK", prepaidCredits: 3, preferredProvider: "GOOGLE" },
  });

  const ASSESSMENT_ID = "demo-assessment";
  await db.assessment.upsert({
    where: { id: ASSESSMENT_ID },
    update: { title: "Backend Engineer Assessment", totalTimeLimitMinutes: 60 },
    create: {
      id: ASSESSMENT_ID,
      orgId: company.id,
      title: "Backend Engineer Assessment",
      description: "Two questions: direct an AI coder on a concurrency problem, then solve an algorithmic problem yourself.",
      totalTimeLimitMinutes: 60,
    },
  });

  const modules = [
    {
      orderIndex: 0,
      title: "High-Throughput Sliding Window Rate Limiter",
      description: "AI steering",
      mode: "STEERING_ONLY" as const,
      timeLimitSec: 35 * 60,
      allowCodeEdit: false,
      allowModelChat: true,
      maxTurns: 8,
      timeoutMs: 10_000,
      memoryLimitMb: 256,
      language: "python",
      problemMarkdown: scenarioMarkdown,
      starterCode,
      testSuiteCode: unitTestSuite,
      publicTestSuiteCode: "",
      seededMutations,
      canaryToken: "_ctx_v9",
      orchestratorModel: "gemini-3.5-flash",
      coderModel: "gemini-2.5-flash",
      tokenCeiling: 75000,
    },
    {
      orderIndex: 1,
      title: "Top K Frequent Elements",
      description: "Algorithmic coding",
      mode: "ALGORITHMIC_DSA" as const,
      timeLimitSec: 20 * 60,
      allowCodeEdit: true,
      allowModelChat: false,
      maxTurns: 0,
      timeoutMs: 10_000,
      memoryLimitMb: 256,
      language: "python",
      problemMarkdown: dsaProblem,
      starterCode: dsaStarter,
      testSuiteCode: dsaHiddenTests,
      publicTestSuiteCode: dsaPublicTests,
      solutionReference: dsaReference,
      seededMutations: [],
      canaryToken: "_ctx_dsa1",
      orchestratorModel: "gemini-3.5-flash",
      coderModel: "gemini-2.5-flash",
      tokenCeiling: 1000,
    },
  ];
  for (const m of modules) {
    await db.assessmentModule.upsert({
      where: { assessmentId_orderIndex: { assessmentId: ASSESSMENT_ID, orderIndex: m.orderIndex } },
      update: m,
      create: { ...m, assessmentId: ASSESSMENT_ID },
    });
  }

  const position = await db.position.upsert({
    where: { id: "demo-position" },
    update: { assessmentId: ASSESSMENT_ID },
    create: {
      id: "demo-position",
      companyId: company.id,
      assessmentId: ASSESSMENT_ID,
      title: "Senior Backend Engineer",
      description: "Demo position tied to the two-module assessment.",
    },
  });

  const session = await ensureDemoSession({ positionId: position.id, assessmentId: ASSESSMENT_ID, candidateName: "Demo Candidate", candidateEmail: "candidate@example.com" });

  console.log(`Seeded company "${company.name}", assessment "Backend Engineer Assessment" (2 modules) and position "${position.title}".`);
  console.log(`Demo candidate link: /screen/${session.accessToken}`);

  // --- PR_AUDIT demo assessment (separate from the two-module demo above) ---
  const PR_ASSESSMENT_ID = "demo-assessment-pr";
  await db.assessment.upsert({
    where: { id: PR_ASSESSMENT_ID },
    update: { title: "Production Readiness Review", totalTimeLimitMinutes: 40 },
    create: {
      id: PR_ASSESSMENT_ID,
      orgId: company.id,
      title: "Production Readiness Review",
      description: "Review a pull request written by a junior engineer with an AI's help, decide if it is ready to ship, and fix it if it is not.",
      totalTimeLimitMinutes: 40,
    },
  });
  const prModule = {
    orderIndex: 0,
    title: "PR #482: Idempotency-key store",
    description: "Production-readiness review",
    mode: "PR_AUDIT" as const,
    timeLimitSec: 30 * 60,
    allowCodeEdit: true,
    allowModelChat: true,
    maxTurns: 12,
    timeoutMs: 10_000,
    memoryLimitMb: 256,
    language: "python",
    problemMarkdown: prBrief,
    starterCode: prStub,
    testSuiteCode: prHiddenTests,
    publicTestSuiteCode: prProbeScaffold,
    solutionReference: prReference,
    seededMutations: [],
    canaryToken: "_ctx_pr1",
    orchestratorModel: "gemini-3.5-flash",
    coderModel: "gemini-2.5-flash",
    tokenCeiling: 60000,
    prMetadata,
  };
  await db.assessmentModule.upsert({
    where: { assessmentId_orderIndex: { assessmentId: PR_ASSESSMENT_ID, orderIndex: 0 } },
    update: prModule,
    create: { ...prModule, assessmentId: PR_ASSESSMENT_ID },
  });
  const prPosition = await db.position.upsert({
    where: { id: "demo-position-pr" },
    update: { assessmentId: PR_ASSESSMENT_ID },
    create: {
      id: "demo-position-pr",
      companyId: company.id,
      assessmentId: PR_ASSESSMENT_ID,
      title: "Staff Engineer (PR review demo)",
      description: "Demo position tied to the PR-audit assessment.",
    },
  });
  const prSession = await ensureDemoSession({ positionId: prPosition.id, assessmentId: PR_ASSESSMENT_ID, candidateName: "Demo PR Reviewer", candidateEmail: "reviewer@example.com" });
  console.log(`PR review demo link: /screen/${prSession.accessToken}`);

  // --- EXAMPLE EXAM: all four module types, Python, unrecorded ---
  const EXAMPLE_ID = "example-exam";
  const exampleData = {
    title: "SpecRank Example Exam (Python)",
    description: "A short, unrecorded sample exam that uses every SpecRank question type.",
    totalTimeLimitMinutes: 45,
    proctoringEnabled: false,
    introMessage: exampleIntro,
  };
  await db.assessment.upsert({
    where: { id: EXAMPLE_ID },
    update: exampleData,
    create: { id: EXAMPLE_ID, orgId: company.id, ...exampleData },
  });
  const exampleModules = [
    { ...modules[0], orderIndex: 0, title: "AI Steering: Rate Limiter", timeLimitSec: 12 * 60, maxTurns: 5 },
    { ...modules[1], orderIndex: 1, title: "Algorithmic: Top K Frequent", timeLimitSec: 8 * 60, canaryToken: "_ctx_exdsa" },
    {
      orderIndex: 2,
      title: "Hybrid: TTL Cache",
      description: "Prompt the AI and/or edit by hand",
      mode: "HYBRID" as const,
      timeLimitSec: 10 * 60,
      allowCodeEdit: true,
      allowModelChat: true,
      maxTurns: 5,
      timeoutMs: 10_000,
      memoryLimitMb: 256,
      language: "python",
      problemMarkdown: hyBrief,
      starterCode: hyStub,
      testSuiteCode: hyTests,
      publicTestSuiteCode: "",
      solutionReference: hyReference,
      seededMutations: hyMutations,
      canaryToken: "_ctx_exhy",
      orchestratorModel: "gemini-3.5-flash",
      coderModel: "gemini-2.5-flash",
      tokenCeiling: 60000,
    },
    { ...prModule, orderIndex: 3, title: "PR Review: Idempotency Store", timeLimitSec: 12 * 60, maxTurns: 8, canaryToken: "_ctx_expr" },
  ];
  for (const m of exampleModules) {
    await db.assessmentModule.upsert({
      where: { assessmentId_orderIndex: { assessmentId: EXAMPLE_ID, orderIndex: m.orderIndex } },
      update: m,
      create: { ...m, assessmentId: EXAMPLE_ID },
    });
  }
  const examplePosition = await db.position.upsert({
    where: { id: "example-position" },
    update: { assessmentId: EXAMPLE_ID },
    create: {
      id: "example-position",
      companyId: company.id,
      assessmentId: EXAMPLE_ID,
      title: "Example Exam: Hiring Manager Preview",
      description: "Share the exam with hiring managers: invite each person from this position.",
    },
  });
  const exampleSession = await ensureDemoSession({ positionId: examplePosition.id, assessmentId: EXAMPLE_ID, candidateName: "Hiring Manager (example)", candidateEmail: "manager@example.com" });
  console.log(`Example exam link: /screen/${exampleSession.accessToken}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => db.$disconnect());
