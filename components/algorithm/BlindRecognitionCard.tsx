"use client";

import { useState, useEffect, useMemo } from "react";
import { Eye, Clock, Search, Check, X, AlertTriangle } from "lucide-react";
import { Input } from "@/components/ui/Field";
import CubeVisualizer3D from "./CubeVisualizer3D";
import { formatResult } from "@/lib/cubing/penalty";

interface BlindRecognitionCardProps {
  caseName: string;
  caseImage?: string;
  setupMoves: string;
  recognition: string[];
  algorithm?: string;
  puzzleType?: string; // "3x3x3", "2x2x2", etc.
  allCaseNames: string[]; // List of all possible case names
  onAnswer: (
    timeMs: number,
    correct: boolean,
    rating?: "again" | "hard" | "good" | "easy",
  ) => void;
  hasStarted?: boolean;
  onStart?: () => void;
  isCustomAlgorithm?: boolean; // Whether this is a user-created custom algorithm
  hasValidNotation?: boolean; // Whether notation is compatible with 3D player
}

export default function BlindRecognitionCard({
  caseName,
  caseImage,
  setupMoves,
  recognition,
  algorithm,
  puzzleType = "3x3x3",
  allCaseNames,
  onAnswer,
  hasStarted = false,
  onStart,
  isCustomAlgorithm = false,
  hasValidNotation = true,
}: BlindRecognitionCardProps) {
  const [startTime, setStartTime] = useState<number>(Date.now());
  const [currentTime, setCurrentTime] = useState<number>(Date.now());
  const [recognitionTime, setRecognitionTime] = useState<number | null>(null);
  const [selectedCase, setSelectedCase] = useState<string>("");
  const [searchQuery, setSearchQuery] = useState("");
  const [isAnswered, setIsAnswered] = useState(false);
  const [wasCorrect, setWasCorrect] = useState(false);
  const [showDropdown, setShowDropdown] = useState(false);

  // Reset state when caseName changes
  useEffect(() => {
    setStartTime(Date.now());
    setCurrentTime(Date.now());
    setRecognitionTime(null);
    setSelectedCase("");
    setSearchQuery("");
    setIsAnswered(false);
    setWasCorrect(false);
    setShowDropdown(false);
  }, [caseName]);

  // Timer update effect
  useEffect(() => {
    if (!isAnswered && hasStarted) {
      const interval = setInterval(() => {
        setCurrentTime(Date.now());
      }, 100);
      return () => clearInterval(interval);
    }
  }, [isAnswered, hasStarted]);

  // Filtered case names based on search query
  const filteredCases = useMemo(() => {
    if (!searchQuery) return allCaseNames.slice(0, 10);
    return allCaseNames
      .filter((name) => name.toLowerCase().includes(searchQuery.toLowerCase()))
      .slice(0, 10);
  }, [allCaseNames, searchQuery]);

  const handleSelectCase = (name: string) => {
    setSelectedCase(name);
    setSearchQuery(name);
    setShowDropdown(false);
  };

  const handleSubmitAnswer = () => {
    if (!selectedCase) return;

    const timeMs = Date.now() - startTime;
    setRecognitionTime(timeMs);

    const correct =
      selectedCase.toLowerCase().trim() === caseName.toLowerCase().trim();
    setWasCorrect(correct);
    setIsAnswered(true);
  };

  const handleRating = (rating: "again" | "hard" | "good" | "easy") => {
    const timeMs = recognitionTime || Date.now() - startTime;
    const correct = rating === "good" || rating === "easy";
    onAnswer(timeMs, correct, rating);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && selectedCase && !isAnswered) {
      e.preventDefault();
      handleSubmitAnswer();
    }
  };

  return (
    <div className="w-full max-w-2xl mx-auto">
      <div className="timer-card">
        {/* Start Practice Prompt */}
        {!hasStarted && onStart && (
          <div className="text-center py-12">
            <Eye className="w-16 h-16 text-(--primary) mx-auto mb-4" />
            <h3 className="text-2xl font-bold text-(--text-primary) font-statement mb-2">
              Blind Recognition
            </h3>
            <p className="text-(--text-muted) mb-6 max-w-md mx-auto">
              True recognition training: identify the case name before seeing
              the answer. Type or select the case you think it is.
            </p>
            <button
              onClick={onStart}
              className="px-8 py-4 bg-(--primary) hover:bg-(--primary-hover) text-(--on-primary) rounded-(--radius-control) transition-colors font-medium text-lg"
            >
              Start Blind Recognition
            </button>
          </div>
        )}

        {/* Practice Content */}
        {hasStarted && (
          <>
            {/* Timer */}
            {!isAnswered && (
              <div className="flex justify-center mb-4">
                <div className="flex items-center gap-2 px-4 py-2 bg-(--surface-elevated) rounded-(--radius-control)">
                  <Clock className="w-4 h-4 text-(--primary)" />
                  <span className="text-lg font-mono text-(--text-primary) font-statement">
                    {Math.floor((currentTime - startTime) / 100) / 10}s
                  </span>
                </div>
              </div>
            )}

            {/* Case Display */}
            <div className="flex flex-col items-center justify-center min-h-77 mb-6">
              {setupMoves && hasValidNotation ? (
                <div className="w-full max-w-md">
                  <CubeVisualizer3D
                    algorithm={setupMoves}
                    puzzle={puzzleType as any}
                    autoPlay={false}
                    showControls={false}
                    height="300px"
                  />
                </div>
              ) : setupMoves && !hasValidNotation ? (
                <div className="w-full max-w-md">
                  <div className="bg-(--surface-elevated) rounded-(--radius-control) border border-(--border) p-6 min-h-62.5 flex flex-col items-center justify-center">
                    <div className="flex items-center gap-2 mb-4">
                      <AlertTriangle className="w-4 h-4 text-(--warning)" />
                      <span className="text-xs text-(--warning)/80">
                        Non-standard notation
                      </span>
                    </div>
                    <p className="font-mono text-lg text-(--text-primary) text-center break-all leading-relaxed">
                      {setupMoves}
                    </p>
                    <p className="text-xs text-(--text-muted) mt-4 text-center">
                      Preview unavailable for this notation
                    </p>
                  </div>
                </div>
              ) : caseImage ? (
                <img
                  src={caseImage}
                  alt="Case to identify"
                  className="max-w-full h-auto rounded-(--radius-control)"
                />
              ) : (
                <div className="w-48 h-48 bg-(--surface-elevated) rounded-(--radius-control) flex items-center justify-center border-2 border-dashed border-(--border)">
                  <div className="text-center text-(--text-muted)">
                    <Eye className="w-12 h-12 mx-auto mb-2 opacity-50" />
                    <p className="text-sm">
                      Identify
                      <br />
                      this case
                    </p>
                  </div>
                </div>
              )}

              {/* Setup Moves - hide for custom algs with non-standard notation */}
              {setupMoves && !(isCustomAlgorithm && !hasValidNotation) && (
                <div className="mt-4 p-3 bg-(--surface-elevated) rounded-(--radius-control)">
                  <p className="text-xs text-(--text-muted) text-center mb-1">
                    Setup
                  </p>
                  <p className="text-sm font-mono text-(--text-primary) text-center">
                    {setupMoves}
                  </p>
                </div>
              )}
            </div>

            {/* Answer Input Section */}
            {!isAnswered ? (
              <div className="space-y-4">
                <div className="text-center">
                  <h3 className="text-2xl font-bold text-(--text-primary) font-statement">
                    What case is this?
                  </h3>
                  <p className="text-sm text-(--text-muted) mt-2">
                    Type or select the case name below
                  </p>
                </div>

                {/* Case Selection Input */}
                <div className="relative">
                  <div className="relative">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-(--text-muted)" />
                    <Input
                      value={searchQuery}
                      onChange={(e) => {
                        setSearchQuery(e.target.value);
                        setSelectedCase("");
                        setShowDropdown(true);
                      }}
                      onFocus={() => setShowDropdown(true)}
                      onKeyDown={handleKeyDown}
                      placeholder="Type case name (e.g., T-Perm, OLL 21)..."
                    />
                  </div>

                  {/* Dropdown */}
                  {showDropdown && filteredCases.length > 0 && (
                    <div className="absolute top-full left-0 right-0 mt-1 bg-(--surface) border border-(--border) rounded-(--radius-control) shadow-lg z-10 max-h-48 overflow-y-auto">
                      {filteredCases.map((name) => (
                        <button
                          key={name}
                          onClick={() => handleSelectCase(name)}
                          className={`w-full text-left px-4 py-2 hover:bg-(--surface-elevated) transition-colors ${
                            selectedCase === name
                              ? "bg-(--primary)/10 text-(--primary)"
                              : "text-(--text-primary)"
                          }`}
                        >
                          {name}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* Submit Button */}
                <button
                  onClick={handleSubmitAnswer}
                  disabled={!selectedCase && !searchQuery}
                  className={`w-full py-3 rounded-(--radius-control) transition-colors font-medium ${
                    selectedCase || searchQuery
                      ? "bg-(--primary) hover:bg-(--primary-hover) text-(--on-primary)"
                      : "bg-(--surface-elevated) text-(--text-muted) cursor-not-allowed"
                  }`}
                >
                  Submit Answer
                </button>
              </div>
            ) : (
              /* Answer Revealed */
              <div className="space-y-4">
                {/* Result */}
                <div
                  className={`text-center p-4 rounded-(--radius-control) border ${
                    wasCorrect
                      ? "bg-(--success)/10 border-(--success)/25"
                      : "bg-(--error)/10 border-(--error)/25"
                  }`}
                >
                  {wasCorrect ? (
                    <div className="flex items-center justify-center gap-2">
                      <Check className="w-6 h-6 text-(--success)" />
                      <span className="text-xl font-bold text-(--success) font-statement">
                        Correct!
                      </span>
                    </div>
                  ) : (
                    <div>
                      <div className="flex items-center justify-center gap-2 mb-2">
                        <X className="w-6 h-6 text-(--error)" />
                        <span className="text-xl font-bold text-(--error) font-statement">
                          Incorrect
                        </span>
                      </div>
                      <p className="text-sm text-(--text-muted)">
                        You guessed:{" "}
                        <span className="font-mono">
                          {selectedCase || searchQuery}
                        </span>
                      </p>
                    </div>
                  )}
                </div>

                {/* Correct Answer */}
                <div className="text-center p-4 bg-(--primary)/10 border border-(--primary)/20 rounded-(--radius-control)">
                  <h3 className="text-3xl font-bold text-(--primary) font-statement">
                    {caseName}
                  </h3>
                  {recognitionTime && (
                    <p className="text-sm text-(--text-muted) mt-2">
                      Recognition time: {formatResult(recognitionTime)}s
                    </p>
                  )}
                </div>

                {/* Algorithm */}
                {algorithm && (
                  <div className="p-4 bg-(--surface-elevated) rounded-(--radius-control)">
                    <h4 className="text-sm font-semibold text-(--text-primary) mb-2">
                      Algorithm:
                    </h4>
                    <p className="text-lg font-mono text-(--text-primary) text-center">
                      {algorithm}
                    </p>
                  </div>
                )}

                {/* Recognition Tips */}
                {recognition && recognition.length > 0 ? (
                  <div className="p-4 bg-(--surface-elevated) rounded-(--radius-control)">
                    <h4 className="text-sm font-semibold text-(--text-primary) mb-2">
                      Recognition Tips:
                    </h4>
                    <ul className="space-y-1">
                      {recognition.map((tip, index) => (
                        <li
                          key={index}
                          className="text-sm text-(--text-secondary) flex items-start gap-2"
                        >
                          <span className="text-(--primary) mt-0.5">
                            •
                          </span>
                          <span>{tip}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : isCustomAlgorithm ? (
                  <div className="p-4 bg-(--surface-elevated) rounded-(--radius-control)">
                    <h4 className="text-sm font-semibold text-(--text-primary) mb-2">
                      Custom Algorithm
                    </h4>
                    <p className="text-sm text-(--text-muted)">
                      This is a custom algorithm from your collection.
                    </p>
                  </div>
                ) : null}

                {/* Rating Buttons */}
                <div className="space-y-3">
                  <div className="text-center">
                    <p className="text-sm text-(--text-muted)">
                      Rate your confidence for this case
                    </p>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    <button
                      onClick={() => handleRating("again")}
                      className="py-3 px-2 bg-(--error)/10 hover:bg-(--error)/10 border border-(--error)/25 text-(--error) rounded-(--radius-control) transition-colors font-medium text-sm"
                    >
                      <div className="font-bold">Again</div>
                      <div className="text-xs opacity-75 mt-1">Didn't know</div>
                    </button>
                    <button
                      onClick={() => handleRating("hard")}
                      className="py-3 px-2 bg-(--warning)/10 hover:bg-(--warning)/10 border border-(--warning)/25 text-(--warning) rounded-(--radius-control) transition-colors font-medium text-sm"
                    >
                      <div className="font-bold">Hard</div>
                      <div className="text-xs opacity-75 mt-1">Struggled</div>
                    </button>
                    <button
                      onClick={() => handleRating("good")}
                      className="py-3 px-2 bg-(--primary)/10 hover:bg-(--primary)/10 border border-(--primary)/25 text-(--primary) rounded-(--radius-control) transition-colors font-medium text-sm"
                    >
                      <div className="font-bold">Good</div>
                      <div className="text-xs opacity-75 mt-1">Normal</div>
                    </button>
                    <button
                      onClick={() => handleRating("easy")}
                      className="py-3 px-2 bg-(--success)/10 hover:bg-(--success)/10 border border-(--success)/25 text-(--success) rounded-(--radius-control) transition-colors font-medium text-sm"
                    >
                      <div className="font-bold">Easy</div>
                      <div className="text-xs opacity-75 mt-1">Instantly</div>
                    </button>
                  </div>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}