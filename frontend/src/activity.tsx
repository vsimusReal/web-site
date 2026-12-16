import { formatTimestamp, type Preferences } from "./preferences";

export type Account = { name: string; login?: string };
type AuthorStamp = { account: Account; at: number };
export type ChangeMetadata = { created?: AuthorStamp; updated: AuthorStamp };

export function recordChange(
  account: Account,
  previous?: ChangeMetadata,
  created = false,
): ChangeMetadata {
  const stamp = { account, at: Date.now() };
  return { created: previous?.created ?? (created ? stamp : undefined), updated: stamp };
}

export function ChangeDetails({
  changes,
  profile,
}: {
  changes?: ChangeMetadata;
  profile: Preferences["profile"];
}) {
  if (!changes) return null;
  const entries =
    changes.created &&
    changes.created !== changes.updated &&
    changes.created.at !== changes.updated.at
      ? ([
          ["Создал", changes.created],
          ["Изменил", changes.updated],
        ] as const)
      : ([[changes.created ? "Создал" : "Изменил", changes.updated]] as const);
  return (
    <div className="change-details">
      {entries.map(([verb, stamp]) => (
        <small key={verb}>
          {verb} {stamp.account.name}
          {stamp.account.login && " (" + stamp.account.login + ")"} ·{" "}
          <time dateTime={new Date(stamp.at).toISOString()}>
            {formatTimestamp(stamp.at, profile)}
          </time>
        </small>
      ))}
    </div>
  );
}
