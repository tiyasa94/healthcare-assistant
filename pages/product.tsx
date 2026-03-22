"use client"

import { useState, FormEvent } from 'react';
import { useAuth } from '@clerk/nextjs';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkBreaks from 'remark-breaks';
import { fetchEventSource } from '@microsoft/fetch-event-source';
import { Protect, PricingTable, UserButton } from '@clerk/nextjs';

function PrescriptionDigitizer() {
    const { getToken } = useAuth();

    // Digitize state
    const [file, setFile] = useState<File | null>(null);
    const [preview, setPreview] = useState<string | null>(null);
    const [digitizeOutput, setDigitizeOutput] = useState('');
    const [digitizeLoading, setDigitizeLoading] = useState(false);

    // Q&A state
    const [question, setQuestion] = useState('');
    const [qnaOutput, setQnaOutput] = useState('');
    const [qnaLoading, setQnaLoading] = useState(false);

    function downloadResult(content: string, filename: string) {
        const blob = new Blob([content], { type: 'text/plain' });  
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        a.click();
        URL.revokeObjectURL(url);
    }

    function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
        const selected = e.target.files?.[0] || null;
        setFile(selected);
        setDigitizeOutput('');
        setQnaOutput('');
        if (selected) {
            setPreview(URL.createObjectURL(selected));
        }
    }

    async function handleDigitize(e: FormEvent) {
        e.preventDefault();
        if (!file) return;
        setDigitizeOutput('');
        setQnaOutput('');
        setDigitizeLoading(true);

        const jwt = await getToken();
        if (!jwt) {
            setDigitizeOutput('Authentication required');
            setDigitizeLoading(false);
            return;
        }

        const formData = new FormData();
        formData.append('file', file);

        const controller = new AbortController();
        let buffer = '';

        await fetchEventSource('/api/prescription/digitize', {
            signal: controller.signal,
            method: 'POST',
            headers: { Authorization: `Bearer ${jwt}` },
            body: formData,
            onmessage(ev) {
                buffer += ev.data;
                setDigitizeOutput(buffer);
            },
            onclose() { setDigitizeLoading(false); },
            onerror(err) {
                console.error('SSE error:', err);
                controller.abort();
                setDigitizeLoading(false);
            },
        });
    }

    async function handleQnA(e: FormEvent) {
        e.preventDefault();
        if (!file || !question) return;
        setQnaOutput('');
        setQnaLoading(true);

        const jwt = await getToken();
        if (!jwt) {
            setQnaOutput('Authentication required');
            setQnaLoading(false);
            return;
        }

        const formData = new FormData();
        formData.append('file', file);
        formData.append('question', question);

        const controller = new AbortController();
        let buffer = '';

        await fetchEventSource('/api/prescription/qna', {
            signal: controller.signal,
            method: 'POST',
            headers: { Authorization: `Bearer ${jwt}` },
            body: formData,
            onmessage(ev) {
                buffer += ev.data;
                setQnaOutput(buffer);
            },
            onclose() { setQnaLoading(false); },
            onerror(err) {
                console.error('SSE error:', err);
                controller.abort();
                setQnaLoading(false);
            },
        });
    }

    return (
        <div className="container mx-auto px-4 py-12 max-w-3xl">
            <h1 className="text-4xl font-bold text-gray-900 dark:text-gray-100 mb-2">
                Prescription Digitizer
            </h1>
            <p className="text-gray-500 dark:text-gray-400 mb-8">
                Upload a handwritten prescription to digitize it and ask questions about it.
            </p>

            {/* Step 1: Upload + Digitize */}
            <form onSubmit={handleDigitize} className="space-y-6 bg-white dark:bg-gray-800 rounded-xl shadow-lg p-8">
                <h2 className="text-xl font-semibold text-gray-800 dark:text-gray-100">
                    Step 1 — Upload Prescription
                </h2>

                <div className="space-y-2">
                    <label className="block text-sm font-medium text-gray-700 dark:text-gray-300">
                        Prescription Image
                    </label>
                    <input
                        type="file"
                        accept="image/*"
                        required
                        onChange={handleFileChange}
                        className="w-full text-sm text-gray-500 file:mr-4 file:py-2 file:px-4 file:rounded-lg file:border-0 file:text-sm file:font-semibold file:bg-blue-50 file:text-blue-700 hover:file:bg-blue-100"
                    />
                </div>

                {preview && (
                    <div className="rounded-lg overflow-hidden border border-gray-200 dark:border-gray-600">
                        <img src={preview} alt="Prescription preview" className="w-full max-h-64 object-contain bg-gray-50 dark:bg-gray-700" />
                    </div>
                )}

                <button
                    type="submit"
                    disabled={digitizeLoading || !file}
                    className="w-full bg-blue-600 hover:bg-blue-700 disabled:bg-blue-400 text-white font-semibold py-3 px-6 rounded-lg transition-colors duration-200"
                >
                    {digitizeLoading ? 'Digitizing...' : 'Digitize Prescription'}
                </button>
            </form>

            {/* Digitize Output */}
            {digitizeOutput && (
                <section className="mt-6 bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-xl shadow-lg p-8">
                    <div className="flex justify-between items-center mb-4">
                        <h2 className="text-lg font-semibold text-gray-800 dark:text-gray-100">
                            Digitized Result
                        </h2>
                        <button
                            onClick={() => downloadResult(digitizeOutput, 'prescription-digitized.txt')}
                            className="flex items-center gap-2 bg-green-600 hover:bg-green-700 text-white text-sm font-medium py-2 px-4 rounded-lg transition-colors"
                        >
                            ⬇️ Download
                        </button>
                    </div>
                    <div className="markdown-content prose prose-blue dark:prose-invert max-w-none text-gray-900 dark:text-gray-100">
                        <ReactMarkdown remarkPlugins={[remarkGfm, remarkBreaks]}>
                            {digitizeOutput}
                        </ReactMarkdown>
                    </div>
                </section>
            )}

            {/* Step 2: Q&A — only shown after digitize */}
            {digitizeOutput && (
                <form onSubmit={handleQnA} className="mt-6 space-y-4 bg-white dark:bg-gray-800 rounded-xl shadow-lg p-8">
                    <h2 className="text-xl font-semibold text-gray-800 dark:text-gray-100">
                        Step 2 — Ask a Question
                    </h2>
                    <p className="text-sm text-gray-500 dark:text-gray-400">
                        e.g. "Are there any side effect of the medicines?"
                    </p>

                    <input
                        type="text"
                        required
                        value={question}
                        onChange={(e) => setQuestion(e.target.value)}
                        placeholder="Ask anything about this prescription..."
                        className="w-full px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent dark:bg-gray-700 dark:text-white"
                    />

                    <button
                        type="submit"
                        disabled={qnaLoading || !question}
                        className="w-full bg-indigo-600 hover:bg-indigo-700 disabled:bg-indigo-400 text-white font-semibold py-3 px-6 rounded-lg transition-colors duration-200"
                    >
                        {qnaLoading ? 'Thinking...' : 'Ask Question'}
                    </button>
                </form>
            )}

            {/* Q&A Output */}
            {qnaOutput && (
                <section className="mt-6 bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-xl shadow-lg p-8">
                    <div className="flex justify-between items-center mb-4">
                        <h2 className="text-lg font-semibold text-gray-800 dark:text-gray-100">
                            Answer
                        </h2>
                        <button
                            onClick={() => downloadResult(qnaOutput, 'prescription-qna.txt')}
                            className="flex items-center gap-2 bg-green-600 hover:bg-green-700 text-white text-sm font-medium py-2 px-4 rounded-lg transition-colors"
                        >
                            ⬇️ Download
                        </button>
                    </div>
                    <div className="markdown-content prose prose-indigo dark:prose-invert max-w-none text-gray-900 dark:text-gray-100">
                        <ReactMarkdown remarkPlugins={[remarkGfm, remarkBreaks]}>
                            {qnaOutput}
                        </ReactMarkdown>
                    </div>
                </section>
            )}
        </div>
    );
}
export default function Product() {
    return (
        <main className="min-h-screen bg-gradient-to-br from-gray-50 to-gray-100 dark:from-gray-900 dark:to-gray-800">
            <div className="absolute top-4 right-4">
                <UserButton showName={true} />
            </div>

            <Protect
                plan="premium_plan"
                fallback={
                    <div className="container mx-auto px-4 py-12">
                        <header className="text-center mb-12">
                            <h1 className="text-5xl font-bold bg-gradient-to-r from-blue-600 to-indigo-600 bg-clip-text text-transparent mb-4">
                                Healthcare Professional Plan
                            </h1>
                            <p className="text-gray-600 dark:text-gray-400 text-lg mb-8">
                                Digitize handwritten prescriptions and get instant AI-powered answers
                            </p>
                        </header>
                        <div className="max-w-4xl mx-auto">
                            <PricingTable />
                        </div>
                    </div>
                }
            >
                <PrescriptionDigitizer />
            </Protect>
        </main>
    );
}