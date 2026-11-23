import { NOTICE_AUDIENCE_LABEL, type NoticeAudience, type NoticeAudiences } from '@usms/shared';

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** "All staff", "Teacher, Accountant", "All parents", "Parents of 5 A, 5 B". */
export function audienceText(
  n: { audience: NoticeAudience; audienceRoles: string[]; audienceSections: string[] },
  a: NoticeAudiences | undefined,
  short = false,
): string {
  switch (n.audience) {
    case 'all':
    case 'parents':
      return NOTICE_AUDIENCE_LABEL[n.audience];
    case 'roles':
      if (short || !a) return plural(n.audienceRoles.length, 'role');
      return n.audienceRoles.map((k) => a.roles.find((r) => r.key === k)?.name ?? k).join(', ');
    case 'sections': {
      if (short || !a) return `Parents · ${plural(n.audienceSections.length, 'section')}`;
      const names = new Map(
        a.classes.flatMap((c) => c.sections.map((s) => [s.id, `${c.classLabel} ${s.name}`])),
      );
      return `Parents of ${n.audienceSections.map((id) => names.get(id) ?? 'an old section').join(', ')}`;
    }
  }
}
