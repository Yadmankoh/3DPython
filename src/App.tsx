import { BlenderChatBot } from './components/BlenderChatBot';

export default function App() {
  return (
    <div className="min-h-screen flex flex-col bg-slate-950 text-slate-100">
      <header className="sticky top-0 z-30 bg-slate-900 border-b border-slate-800 px-6 py-3.5 flex items-center justify-between gap-6">
        <span className="font-display text-xl font-semibold tracking-tight text-white whitespace-nowrap">
          Blender Script Studio
        </span>
        <span className="text-xs text-slate-400 hidden sm:inline">
          Чат-бот генератор 3D-сцен на Python (Blender 3.6 – 5.0+)
        </span>
      </header>
      <main className="flex-1">
        <BlenderChatBot showRepoDownload={false} />
      </main>
    </div>
  );
}
