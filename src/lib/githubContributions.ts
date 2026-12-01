export interface ContributionDay {
  contributionCount: number;
  date: Date;
}

export type ContributionWeek = (ContributionDay | null)[];

export interface ContributionInfo {
  totalContributions: number;
  weeks: ContributionWeek[];
}

const QUERY = `
  query ($username: String!, $from: DateTime!, $to: DateTime!) {
    user(login: $username) {
      contributionsCollection(from: $from, to: $to) {
        contributionCalendar {
          totalContributions
          weeks {
            contributionDays {
              contributionCount
              date
            }
          }
        }
      }
    }
  }
`;

interface GraphQLCalendar {
  totalContributions: number;
  weeks: Array<{
    contributionDays: Array<{
      contributionCount: number;
      date: string;
    }>;
  }>;
}

const contributionsCache = new Map<string, Promise<ContributionInfo>>();

function addYears(date: Date, years: number): Date {
  const newDate = new Date(date);
  newDate.setUTCFullYear(date.getUTCFullYear() + years);
  return newDate;
}

function formatISODate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/**
 * Fetches one year of contribution data from the GitHub GraphQL API.
 */
async function fetchContributionsGraphQL(
  username: string,
  from: Date,
  to: Date,
  token: string,
): Promise<{ totalContributions: number; weeks: ContributionDay[][] }> {
  const response = await fetch("https://api.github.com/graphql", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      "User-Agent": "artusmosquet.com-build",
    },
    body: JSON.stringify({
      query: QUERY,
      variables: {
        username,
        from: from.toISOString(),
        to: to.toISOString(),
      },
    }),
  });

  if (!response.ok) {
    throw new Error(
      `GitHub GraphQL error (${response.status} ${response.statusText}): ${await response.text()}`,
    );
  }

  const payload = (await response.json()) as {
    data?: {
      user?: {
        contributionsCollection?: {
          contributionCalendar?: GraphQLCalendar;
        };
      };
    };
    errors?: Array<{ message: string }>;
  };

  if (payload.errors?.length) {
    throw new Error(
      `GitHub GraphQL errors: ${payload.errors.map((e) => e.message).join("; ")}`,
    );
  }

  const calendar = payload.data?.user?.contributionsCollection?.contributionCalendar;
  if (!calendar) {
    throw new Error("GitHub GraphQL response missing contributionCalendar");
  }

  return {
    totalContributions: calendar.totalContributions,
    weeks: calendar.weeks.map((week) =>
      week.contributionDays.map((day) => ({
        contributionCount: day.contributionCount,
        date: new Date(`${day.date}T00:00:00Z`),
      })),
    ),
  };
}

/**
 * Fallback: fetches one year of public contribution data from GitHub's HTML fragment
 * when no API token is configured (e.g. local builds without GH_API_TOKEN).
 */
async function fetchContributionsHTML(
  username: string,
  from: Date,
  to: Date,
): Promise<{ totalContributions: number; weeks: ContributionDay[][] }> {
  const url = `https://github.com/users/${encodeURIComponent(username)}/contributions?from=${formatISODate(from)}&to=${formatISODate(to)}`;
  const response = await fetch(url, {
    headers: {
      "User-Agent": "artusmosquet.com-build",
      Accept: "text/html",
    },
  });

  if (!response.ok) {
    throw new Error(
      `GitHub contributions HTML error (${response.status} ${response.statusText})`,
    );
  }

  const html = await response.text();

  const tooltips = new Map<string, string>();
  const tooltipRegex = /<tool-tip\b([^>]*)>([\s\S]*?)<\/tool-tip>/g;
  let tooltipMatch: RegExpExecArray | null;
  while ((tooltipMatch = tooltipRegex.exec(html)) !== null) {
    const forMatch = tooltipMatch[1].match(/\bfor="([^"]+)"/);
    if (forMatch) {
      tooltips.set(forMatch[1], tooltipMatch[2].trim());
    }
  }

  const days: ContributionDay[] = [];
  const tdRegex = /<td\b([^>]*)>/g;
  let tdMatch: RegExpExecArray | null;
  while ((tdMatch = tdRegex.exec(html)) !== null) {
    const attrs = tdMatch[1];
    const dateMatch = attrs.match(/\bdata-date="(\d{4}-\d{2}-\d{2})"/);
    const idMatch = attrs.match(/\bid="([^"]+)"/);
    if (!dateMatch || !idMatch) continue;

    const tipText = tooltips.get(idMatch[1]) ?? "";
    const countMatch = tipText.match(/(\d+)\s+contribution/i);
    const contributionCount = countMatch ? Number(countMatch[1]) : 0;

    days.push({
      contributionCount,
      date: new Date(`${dateMatch[1]}T00:00:00Z`),
    });
  }

  days.sort((a, b) => a.date.getTime() - b.date.getTime());

  const weeks: ContributionDay[][] = [];
  let currentWeek: ContributionDay[] = [];
  for (const day of days) {
    if (day.date.getUTCDay() === 0 && currentWeek.length > 0) {
      weeks.push(currentWeek);
      currentWeek = [];
    }
    currentWeek.push(day);
  }
  if (currentWeek.length > 0) {
    weeks.push(currentWeek);
  }

  const totalContributions = days.reduce(
    (sum, day) => sum + day.contributionCount,
    0,
  );

  return { totalContributions, weeks };
}

function mergeYearBatches(
  batches: Array<{ totalContributions: number; weeks: ContributionDay[][] }>,
  endDate: Date,
): ContributionInfo {
  const totalContributions = batches.reduce(
    (sum, batch) => sum + batch.totalContributions,
    0,
  );

  const combinedWeeks: ContributionWeek[] = [];
  for (const batch of batches) {
    const batchWeeks: ContributionWeek[] = batch.weeks.map((week) => [...week]);
    // Handle the case where a week is split across calendar years
    if (batchWeeks.length > 0 && batchWeeks[0].length < 7) {
      const firstNewWeek = batchWeeks.shift()!;
      if (combinedWeeks.length > 0) {
        const lastWeek = combinedWeeks[combinedWeeks.length - 1];
        if (lastWeek.length + firstNewWeek.length === 7) {
          lastWeek.push(...firstNewWeek);
        } else {
          combinedWeeks.push(firstNewWeek);
        }
      } else {
        const paddedWeek: ContributionWeek = [];
        for (let i = firstNewWeek.length; i < 7; i++) {
          paddedWeek.push(null);
        }
        paddedWeek.push(...firstNewWeek);
        combinedWeeks.push(paddedWeek);
      }
    }
    combinedWeeks.push(...batchWeeks);
  }

  if (combinedWeeks.length === 0) {
    return { totalContributions: 0, weeks: [] };
  }

  // Remove days/weeks in the future
  const lastGoodWeek = combinedWeeks.findLastIndex((week) =>
    week.some((day) => !day || day.date <= endDate),
  );
  if (lastGoodWeek === -1) {
    return { totalContributions: 0, weeks: [] };
  }
  combinedWeeks.splice(lastGoodWeek + 1);
  combinedWeeks[combinedWeeks.length - 1] = combinedWeeks[
    combinedWeeks.length - 1
  ].filter((day) => !day || day.date <= endDate);

  return {
    totalContributions,
    weeks: combinedWeeks,
  };
}

/**
 * Fetches GitHub contributions for the given user from startDate up to today.
 * Uses the GitHub GraphQL API when GH_API_TOKEN / GITHUB_TOKEN is set,
 * and falls back to GitHub's public contributions fragment otherwise.
 */
export function getGitHubContributionWeeks(
  username: string,
  startDate: Date,
): Promise<ContributionInfo> {
  const cacheKey = `${username}:${startDate.toISOString()}`;
  const cached = contributionsCache.get(cacheKey);
  if (cached) return cached;

  const promise = (async (): Promise<ContributionInfo> => {
    const skipRemote =
      (import.meta.env.SKIP_REMOTE || process.env.SKIP_REMOTE) === "true";
    if (skipRemote) {
      return { totalContributions: 0, weeks: [] };
    }

    const endDate = new Date();
    const token =
      import.meta.env.GH_API_TOKEN ||
      process.env.GH_API_TOKEN ||
      import.meta.env.GITHUB_TOKEN ||
      process.env.GITHUB_TOKEN;

    const ranges: Array<{ from: Date; to: Date }> = [];
    for (
      let from = new Date(startDate);
      from <= endDate;
      from = addYears(from, 1)
    ) {
      const to = new Date(from);
      to.setUTCFullYear(from.getUTCFullYear(), 11, 31);
      to.setUTCHours(23, 59, 59, 999);
      ranges.push({ from: new Date(from), to });
    }

    if (token) {
      try {
        const batches = await Promise.all(
          ranges.map(({ from, to }) =>
            fetchContributionsGraphQL(username, from, to, token),
          ),
        );
        return mergeYearBatches(batches, endDate);
      } catch (err) {
        console.warn(
          "[github-contributions] GraphQL fetch failed, falling back to public contributions page:",
          err,
        );
      }
    }

    try {
      const batches = await Promise.all(
        ranges.map(({ from, to }) =>
          fetchContributionsHTML(username, from, to),
        ),
      );
      return mergeYearBatches(batches, endDate);
    } catch (err) {
      console.warn(
        "[github-contributions] Unable to fetch GitHub contributions:",
        err,
      );
      return { totalContributions: 0, weeks: [] };
    }
  })();

  contributionsCache.set(cacheKey, promise);
  return promise;
}
