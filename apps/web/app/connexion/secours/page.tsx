import Link from 'next/link';
import { cookies } from 'next/headers';
import { CodesSecours } from '../../formulaires-auth';

export default async function Secours() {
  const brut = (await cookies()).get('codes-secours')?.value;
  let d: { codes: string[]; suite: string } | undefined;
  try {
    d = brut ? JSON.parse(brut) : undefined;
  } catch {
    d = undefined;
  }
  return (
    <div className="mx-auto max-w-md space-y-4 pt-10">
      {d ? <CodesSecours codes={d.codes} suite={d.suite} /> : <p className="text-sm">Les codes de secours ne sont plus affichables. <Link className="text-accent" href="/">Continuer</Link></p>}
    </div>
  );
}
