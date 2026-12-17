import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Download,
  FileCheck2,
  Hourglass,
  Lock,
  Search,
  ShieldCheck,
} from 'lucide-react';
import { useMisu } from '../context/MisuContext';
import type { TestReport } from '../types/misu';
import { downloadTestReportPdf } from '../utils/pdfLetter';

const DEMO_REPORT_CODES = [
  'MISU-DEMO-BLOOD-1001',
  'MISU-DEMO-URINE-1002',
  'MISU-DEMO-XRAY-1003',
  'MISU-DEMO-CT-1004',
  'MISU-DEMO-MRI-1005',
];

const STATUS_META: Record<
  TestReport['status'],
  { label: string; color: string; icon: React.FC<{ className?: string }> }
> = {
  ready: {
    label: 'Ready to download',
    color: 'text-emerald-700 dark:text-emerald-400',
    icon: CheckCircle2,
  },
  in_progress: {
    label: 'In progress',
    color: 'text-sky-700 dark:text-sky-400',
    icon: Hourglass,
  },
  not_ready: {
    label: 'Not ready yet',
    color: 'text-amber-700 dark:text-amber-400',
    icon: Clock,
  },
};

export const ReportsView: React.FC = () => {
  const { user, myReports, seedDemoEnabled, apiFetch, refreshAll } = useMisu();

  const [testCode, setTestCode] = useState('');
  const [patientName, setPatientName] = useState(user?.fullName || '');
  const [patientDob, setPatientDob] = useState(user?.dob || '');
  const [lookupResult, setLookupResult] = useState<TestReport | null>(null);
  const [signedDownloadUrl, setSignedDownloadUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLookupResult(null);
    setSignedDownloadUrl(null);
    setLoading(true);
    try {
      const data = await apiFetch<{
        report: TestReport;
        signedDownloadToken?: string;
        downloadUrl?: string;
      }>('/api/reports/lookup', {
        method: 'POST',
        body: JSON.stringify({
          testCode: testCode.trim().toUpperCase(),
          patientName: patientName.trim(),
          patientDob,
        }),
      });
      setLookupResult(data.report);
      setSignedDownloadUrl(data.downloadUrl || null);
      await refreshAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to find or verify this test report.');
    } finally {
      setLoading(false);
    }
  };

  const applySampleCode = (code: string) => {
    setTestCode(code);
    setPatientName('Demo Patient');
    setPatientDob('1990-01-01');
    setError(null);
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 pt-5 pb-12 space-y-6">
      <div>
        <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white">
          Medical Test Reports
        </h1>
        <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
          Enter the unique test code provided by your hospital or lab to track and download blood tests, urine tests, CT scans, MRIs, and X-rays without travelling back.
        </p>
      </div>

      {/* Secure Test Code Lookup Form */}
      <section className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-6 sm:p-8 shadow-sm space-y-5">
        <div className="flex items-center gap-2 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
          <ShieldCheck className="w-4 h-4" />
          Identity-verified access · Rate-limited · Short-lived signed downloads with access logging
        </div>

        <form onSubmit={handleLookup} className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label htmlFor="rep-code" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Unique Test Code
              </label>
              <input
                id="rep-code"
                type="text"
                required
                value={testCode}
                onChange={(e) => setTestCode(e.target.value.toUpperCase())}
                placeholder="Enter lab test code"
                className="w-full h-12 px-4 rounded-2xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono text-sm uppercase focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>

            <div>
              <label htmlFor="rep-name" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Patient Full Name (Verification)
              </label>
              <input
                id="rep-name"
                type="text"
                required
                value={patientName}
                onChange={(e) => setPatientName(e.target.value)}
                placeholder="Matches lab receipt"
                className="w-full h-12 px-4 rounded-2xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>

            <div>
              <label htmlFor="rep-dob" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Patient Date of Birth
              </label>
              <input
                id="rep-dob"
                type="date"
                required
                value={patientDob}
                onChange={(e) => setPatientDob(e.target.value)}
                className="w-full h-12 px-4 rounded-2xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            {seedDemoEnabled ? (
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                <span className="font-semibold text-amber-700 dark:text-amber-400">
                  Try demo reports (Demo Patient · 1990-01-01):
                </span>
                {DEMO_REPORT_CODES.map((code) => (
                  <button
                    key={code}
                    type="button"
                    onClick={() => applySampleCode(code)}
                    className="px-2 py-1 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 font-mono text-[11px] font-semibold text-amber-800 dark:text-amber-300 hover:bg-amber-100 cursor-pointer"
                  >
                    {code}
                  </button>
                ))}
              </div>
            ) : (
              <span className="text-xs text-slate-400">
                Enter the code printed on your diagnostic lab receipt.
              </span>
            )}

            <button
              type="submit"
              disabled={loading}
              className="px-6 py-3 rounded-2xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-60"
            >
              <Search className="w-4 h-4" />
              {loading ? 'Verifying...' : 'Check Report Status'}
            </button>
          </div>
        </form>

        {error && (
          <div className="rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 px-4 py-3 text-xs font-medium text-rose-700 dark:text-rose-300">
            {error}
          </div>
        )}

        {/* Lookup Result Card */}
        {lookupResult && (
          <div className="rounded-3xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 p-5 space-y-4">
            {lookupResult.isDemo && (
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-amber-100 dark:bg-amber-950/60 border border-amber-300 dark:border-amber-800 text-[11px] font-bold text-amber-900 dark:text-amber-200">
                <AlertTriangle className="w-3.5 h-3.5" />
                DEMO SAMPLE — NOT A REAL MEDICAL REPORT
              </div>
            )}

            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="font-mono text-xs text-slate-500">{lookupResult.testCode}</p>
                <h3 className="font-display text-lg font-bold text-slate-900 dark:text-white mt-0.5">
                  {lookupResult.testName}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {lookupResult.providerName} · {lookupResult.testCategory}
                </p>
              </div>

              {(() => {
                const meta = STATUS_META[lookupResult.status];
                const Icon = meta.icon;
                return (
                  <span className={`inline-flex items-center gap-1.5 text-xs font-bold ${meta.color}`}>
                    <Icon className="w-4 h-4" />
                    {meta.label}
                  </span>
                );
              })()}
            </div>

            {lookupResult.status === 'ready' ? (
              <div className="space-y-3">
                {lookupResult.reportSummary && (
                  <p className="text-sm text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200/80 dark:border-slate-800 leading-relaxed">
                    {lookupResult.reportSummary}
                  </p>
                )}
                <div className="flex flex-wrap items-center gap-3">
                  {signedDownloadUrl && (
                    <a
                      href={signedDownloadUrl}
                      download={lookupResult.reportFileName || `Misu-Report-${lookupResult.testCode}.pdf`}
                      className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
                    >
                      <Download className="w-4 h-4" />
                      Download Signed A4 PDF
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => downloadTestReportPdf(lookupResult)}
                    className="px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
                  >
                    <Download className="w-4 h-4" />
                    Save PDF Copy
                  </button>
                </div>
              </div>
            ) : (
              <p className="text-xs text-slate-600 dark:text-slate-300">
                {lookupResult.expectedTime
                  ? `Expected ready time: ${lookupResult.expectedTime}. This report has been linked to your account so you will see it here once uploaded.`
                  : 'Your lab is currently processing this test. Check back shortly.'}
              </p>
            )}
          </div>
        )}
      </section>

      {/* Linked Reports List */}
      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
            Your Linked Reports ({myReports.length})
          </h2>
          <span className="text-xs text-slate-500 flex items-center gap-1">
            <Lock className="w-3.5 h-3.5" />
            Private to your account
          </span>
        </div>

        {myReports.length === 0 ? (
          <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-10 text-center">
            <FileCheck2 className="w-10 h-10 text-slate-300 dark:text-slate-600 mx-auto mb-3" />
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
              No medical reports linked yet
            </h3>
            <p className="text-xs text-slate-500 mt-1">
              Enter any hospital test code above to verify your identity and link it to your account.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {myReports.map((rep) => {
              const meta = STATUS_META[rep.status];
              const Icon = meta.icon;
              return (
                <div
                  key={rep.id}
                  className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-sm"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-mono font-semibold text-slate-500">{rep.testCode}</span>
                      <span aria-hidden="true">·</span>
                      <span className={`inline-flex items-center gap-1 font-bold ${meta.color}`}>
                        <Icon className="w-3.5 h-3.5" />
                        {meta.label}
                      </span>
                      {rep.isDemo && (
                        <span className="px-2 py-0.5 rounded-md bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-200 text-[10px] font-bold">
                          DEMO SAMPLE
                        </span>
                      )}
                    </div>
                    <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                      {rep.testName}
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {rep.providerName} · {rep.testCategory}
                      {rep.expectedTime && rep.status !== 'ready' ? ` · Expected: ${rep.expectedTime}` : ''}
                    </p>
                  </div>

                  {rep.status === 'ready' ? (
                    <button
                      type="button"
                      onClick={() => downloadTestReportPdf(rep)}
                      className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0 whitespace-nowrap"
                    >
                      <Download className="w-4 h-4" />
                      Download Report
                    </button>
                  ) : (
                    <span className="text-xs font-medium text-slate-400 shrink-0">
                      Pending lab upload
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
