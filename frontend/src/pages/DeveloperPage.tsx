import { Link } from "react-router-dom";
import { ArrowLeft, Brain, Code2, Cpu, Globe, Target, Terminal } from "lucide-react";

const INTERESTS = [
  { icon: Brain, label: "Artificial Intelligence" },
  { icon: Cpu, label: "Machine Learning" },
  { icon: Globe, label: "Web Development" },
  { icon: Terminal, label: "Problem Solving" },
];

export default function DeveloperPage() {
  return (
    <div className="mx-auto max-w-4xl px-4 py-12 sm:px-6 sm:py-16">
      <Link to="/" className="inline-flex items-center gap-1.5 text-sm text-mute hover:text-ink">
        <ArrowLeft size={14} /> All tools
      </Link>

      <div className="mt-6">
        <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-3 py-1 text-xs font-medium text-accent">
          <Code2 size={13} /> Know About Developer
        </span>

        <div className="relative mt-5 overflow-hidden rounded-2xl border border-line bg-surface p-6 shadow-sm sm:p-10">
          <div className="pointer-events-none absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-accent/40 via-accent to-accent/40" />

          <div className="flex flex-col gap-6 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-4">
              <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-accent font-display text-2xl font-bold text-accent-ink shadow-md">
                AK
              </div>
              <div>
                <h1 className="font-display text-3xl font-bold tracking-tight sm:text-4xl">
                  Hi, I'm Ashish Kumar
                </h1>
                <p className="mt-1 font-display text-sm font-semibold text-accent sm:text-base">
                  Developer | Problem Solver | Tech Enthusiast
                </p>
              </div>
            </div>
          </div>

          <div className="mt-8 space-y-4 text-base leading-relaxed text-mute">
            <p>
              I'm a third-year Computer Science student passionate about building innovative digital solutions. I love
              exploring Artificial Intelligence, Machine Learning, and Web Development while turning creative ideas into
              real-world applications.
            </p>
            <p>
              With a strong interest in programming and problem-solving, I continuously challenge myself to learn new
              technologies, build meaningful projects, and grow as a developer.
            </p>
          </div>

          <div className="mt-8 rounded-xl border border-accent/30 bg-sunk/70 p-5">
            <div className="flex items-start gap-3">
              <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent text-accent-ink">
                <Target size={16} />
              </span>
              <p className="text-sm leading-relaxed text-ink sm:text-base">
                <strong className="font-display font-semibold">My Goal:</strong> To create technology that solves real
                problems and makes a difference.
              </p>
            </div>
          </div>

          <div className="mt-8 flex flex-wrap gap-2.5">
            {INTERESTS.map(({ icon: Icon, label }) => (
              <span
                key={label}
                className="inline-flex items-center gap-2 rounded-full border border-line bg-bg px-3.5 py-1.5 text-xs font-medium text-ink"
              >
                <Icon size={14} className="text-accent" />
                {label}
              </span>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
