import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { ArrowLeft, Printer } from 'lucide-react';
import QRCode from 'qrcode';
import type { ParentLanguage } from '@usms/shared';
import { Button, ErrorState, Skeleton } from '@usms/ui';
import { api, unwrap } from '../../lib/api';
import { useBootstrap } from '../../lib/bootstrap';
import { printPage } from '../../lib/documents';
import { SchoolLogo } from '../../lib/SchoolLogo';

/** On paper every language the school offers stands side by side, so these aren't `t()` texts. */
type Words = { title: string; get: string; scan: string; signIn: string; code: string };
const WORDS: Record<'en' | ParentLanguage, Words> = {
  en: {
    title: 'Our school on your phone',
    get: 'Get the app “Gurukul” from Google Play.',
    scan: 'Open it and scan this code, or type the school code.',
    signIn: 'Sign in as a parent with the mobile number or email the school has for you.',
    code: 'School code',
  },
  hi: {
    title: 'हमारा स्कूल आपके फ़ोन पर',
    get: 'Google Play से “Gurukul” ऐप लें।',
    scan: 'ऐप खोलें और यह कोड स्कैन करें, या स्कूल कोड लिखें।',
    signIn: 'स्कूल के पास दर्ज अपने मोबाइल नंबर या ईमेल से अभिभावक के रूप में साइन इन करें।',
    code: 'स्कूल कोड',
  },
  or: {
    title: 'ଆମ ସ୍କୁଲ ଆପଣଙ୍କ ଫୋନରେ',
    get: 'Google Play ରୁ “Gurukul” ଆପ୍ ନିଅନ୍ତୁ।',
    scan: 'ଆପ୍ ଖୋଲି ଏହି କୋଡ୍ ସ୍କାନ୍ କରନ୍ତୁ, କିମ୍ବା ସ୍କୁଲ କୋଡ୍ ଲେଖନ୍ତୁ।',
    signIn: 'ସ୍କୁଲ ପାଖରେ ଥିବା ଆପଣଙ୍କ ମୋବାଇଲ୍ ନମ୍ବର କିମ୍ବା ଇମେଲ୍ ଦେଇ ଅଭିଭାବକ ଭାବେ ସାଇନ୍ ଇନ୍ କରନ୍ତୁ।',
    code: 'ସ୍କୁଲ କୋଡ୍',
  },
};

/** Always black on white with its empty border, whatever the theme: scanners need both. */
function useQr(text: string | null | undefined) {
  return useQuery({
    queryKey: ['qr', text],
    queryFn: () => QRCode.toDataURL(text!, { margin: 4, width: 800, errorCorrectionLevel: 'M' }),
    enabled: !!text,
    staleTime: Infinity,
  }).data;
}

/**
 * A poster for the notice board: the school's QR code for the Android app (ADR-030 (3)). The code
 * holds the school code only, because the app refuses anything that looks like an address.
 */
export function AppPosterPage() {
  const boot = useBootstrap();
  const app = useQuery({
    queryKey: ['app-version'],
    queryFn: () => unwrap(api.GET('/api/v1/app-version')),
  });
  const school = boot.data?.settings.school;
  const qr = useQr(school?.code);
  const store = useQr(app.data?.storeUrl);

  if (boot.isError || app.isError)
    return (
      <ErrorState
        onRetry={() => {
          void boot.refetch();
          void app.refetch();
        }}
      />
    );
  if (!school || !app.data || !qr) return <Skeleton className="h-96 w-full" />;
  const langs = ['en', ...(boot.data?.settings.parentLanguages ?? [])] as const;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-3 print:hidden">
        <Link
          to="/settings"
          className="flex w-fit items-center gap-1.5 text-sm text-muted hover:text-text touch:min-h-11"
        >
          <ArrowLeft className="size-4" /> Settings
        </Link>
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="flex max-w-2xl flex-col gap-1">
            <h1 className="text-[2rem] font-semibold">Poster for the app</h1>
            <p className="text-muted">
              One A4 page for the notice board or a circular. Parents and staff scan it once, the
              first time they open the Android app.
            </p>
          </div>
          <Button variant="primary" onClick={printPage}>
            <Printer /> Print
          </Button>
        </div>
        {app.data.storeUrl ? null : (
          <p className="rounded-[var(--radius-input)] border border-border bg-surface-1 px-3 py-2 text-sm">
            The app isn’t on Google Play yet. Wait with printing, or parents will look for it in
            vain.
          </p>
        )}
      </div>

      <article className="mx-auto flex w-full max-w-[190mm] flex-col items-center gap-6 rounded-[var(--radius-card)] bg-white p-8 text-center text-black print:max-w-none print:rounded-none print:p-0">
        <SchoolLogo className="size-24" />
        <h2 className="text-3xl font-semibold text-balance">{school.name}</h2>
        {langs.map((l) => (
          <p key={l} lang={l} className="-mt-3 text-xl">
            {WORDS[l].title}
          </p>
        ))}
        <div className="flex flex-col items-center">
          <img
            src={qr}
            alt={`QR code with the school code ${school.code}`}
            className="size-[75mm] [image-rendering:pixelated]"
          />
          <p className="text-sm">{langs.map((l) => WORDS[l].code).join(' · ')}</p>
          <p className="break-all font-mono text-3xl font-semibold">{school.code}</p>
        </div>
        <div className="flex w-full flex-col gap-4 text-left">
          {langs.map((l) => (
            <ol key={l} lang={l} className="flex list-decimal flex-col gap-1 pl-6 text-base">
              <li>{WORDS[l].get}</li>
              <li>{WORDS[l].scan}</li>
              <li>{WORDS[l].signIn}</li>
            </ol>
          ))}
        </div>
        {store ? (
          <div className="flex items-center gap-3 self-start text-left text-sm">
            <img
              src={store}
              alt="QR code for the app on Google Play"
              className="size-[28mm] [image-rendering:pixelated]"
            />
            <p>
              Google Play
              <br />
              Scan this small one with the phone’s camera to get the app.
            </p>
          </div>
        ) : null}
      </article>
    </div>
  );
}
