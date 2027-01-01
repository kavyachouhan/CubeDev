"use client";

import { useState, useEffect } from "react";
import { useQuery, useMutation } from "convex/react";
import { useAccountQuery } from "@/lib/hooks/useAccountQuery";
import { api } from "@/convex/_generated/api";
import { useUser } from "@/components/UserProvider";
import dynamic from "next/dynamic";
import { ArrowLeft, Trophy } from "lucide-react";
import { ButtonLink } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { Skeleton, SkeletonCard } from "@/components/ui/Skeleton";
import { LoadingState } from "@/components/ui/Spinner";

// Import components
import RoomHeader from "./RoomHeader";
import RoomScrambleDisplay from "./RoomScrambleDisplay";
import RoomProgress from "./RoomProgress";
import RoomLeaderboard from "./RoomLeaderboard";
import RoomJoinCard from "./RoomJoinCard";
import RoomTimer from "./RoomTimer";
import EditRoomModal from "./EditRoomModal";
import RoomClosureReport from "./RoomClosureReport";
import UserSolvesCard from "./UserSolvesCard";
import { getEventName, getEventOrDefault } from "@/lib/cubing/events";
import type { Penalty } from "@/lib/cubing/penalty";

// Dynamically import ScramblePreview
const ScramblePreview = dynamic(
  () => import("@/components/timer/ScramblePreview"),
  {
    loading: () => (
      <SkeletonCard label="Loading scramble preview">
        <Skeleton className="h-5 w-40 mb-4" />
        <Skeleton radius="panel" className="w-full min-h-50" />
      </SkeletonCard>
    ),
    ssr: false,
  }
);

interface ChallengeRoomProps {
  roomId: string;
}

function formatTimeRemaining(expiresAt: number): string {
  const now = Date.now();
  const remaining = expiresAt - now;

  if (remaining <= 0) return "Expired";

  const hours = Math.floor(remaining / (1000 * 60 * 60));
  const minutes = Math.floor((remaining % (1000 * 60 * 60)) / (1000 * 60));

  if (hours > 24) {
    const days = Math.floor(hours / 24);
    return `${days}d ${hours % 24}h`;
  } else if (hours > 0) {
    return `${hours}h ${minutes}m`;
  } else {
    return `${minutes}m`;
  }
}

export default function ChallengeRoom({ roomId }: ChallengeRoomProps) {
  const { user } = useUser();
  const [currentSolveIndex, setCurrentSolveIndex] = useState(0);
  const [showEditModal, setShowEditModal] = useState(false);
  const [isJoining, setIsJoining] = useState(false);

  // Queries
  const roomDetails = useQuery(api.challengeRooms.getRoomDetails, { roomId });
  const userParticipation = useAccountQuery(
    api.challengeRooms.getUserParticipation,
    user?.convexId ? { userId: user.convexId, roomId } : "skip"
  );

  // Mutations
  const joinRoom = useMutation(api.challengeRooms.joinRoom);
  const submitSolve = useMutation(api.challengeRooms.submitSolve);

  // Update current solve index when userParticipation changes
  useEffect(() => {
    if (userParticipation?.participant) {
      setCurrentSolveIndex(userParticipation.participant.solvesCompleted);
    }
  }, [userParticipation?.participant]);

  // Handle joining room
  const handleJoinRoom = async () => {
    if (!user?.convexId || isJoining) return;

    setIsJoining(true);
    try {
      await joinRoom({ userId: user.convexId, roomId });
    } catch (error) {
      console.error("Failed to join room:", error);
    } finally {
      setIsJoining(false);
    }
  };

  // Handle solve completion
  const handleSolveComplete = async (
    time: number,
    penalty: Penalty,
    inspectionPenalty: Penalty
  ) => {
    if (!user?.convexId || !userParticipation?.participant) return;

    try {
      await submitSolve({
        userId: user.convexId,
        roomId,
        solveNumber: currentSolveIndex + 1,
        time,
        penalty,
        inspectionPenalty,
      });

      setCurrentSolveIndex((prev) => prev + 1);
    } catch (error) {
      console.error("Failed to submit solve:", error);
    }
  };

  // Handle edit room
  const handleEditRoom = () => {
    setShowEditModal(true);
  };

  // Loading state
  if (!roomDetails) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <LoadingState label="Loading challenge room…" />
      </div>
    );
  }

  // Room not found
  if (!roomDetails.room) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4">
        <EmptyState
          size="page"
          icon={<Trophy />}
          title="Room not found"
          description={`The room code "${roomId}" does not exist or has expired.`}
          action={
            <ButtonLink
              href="/cube-lab/challenges"
              iconLeft={<ArrowLeft className="w-4 h-4" />}
            >
              Back to Challenges
            </ButtonLink>
          }
        />
      </div>
    );
  }

  const { room, participants } = roomDetails;
  const event = {
    name: getEventName(room.event),
    icon: getEventOrDefault(room.event).icon,
  };
  const timeRemaining = formatTimeRemaining(room.expiresAt);
  const isExpired = room.isExpired || room.expiresAt < Date.now();
  const userHasJoined = userParticipation?.participant;
  const isCompleted = userHasJoined?.isCompleted || false;
  const canEdit = user?.convexId === room.createdBy;

  // Get current scramble
  const currentScramble =
    userHasJoined && currentSolveIndex < room.scrambles.length
      ? room.scrambles[currentSolveIndex]
      : room.scrambles[0];

  return (
    <div className="container-responsive py-4 md:py-8">
      <RoomHeader
        room={room}
        event={event}
        timeRemaining={timeRemaining}
        isExpired={isExpired}
        onEdit={handleEditRoom}
        canEdit={canEdit}
      />

      {/* Room Closure Report */}
      {isExpired ? (
        <RoomClosureReport
          room={room}
          participants={participants}
          event={event}
        />
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-4 gap-4 md:gap-6">
          {/* Left Column - Controls & Timer */}
          <div className="xl:col-span-2 space-y-4 md:space-y-6">
            {!userHasJoined && (
              <RoomJoinCard onJoin={handleJoinRoom} isLoading={isJoining} />
            )}

            {userHasJoined && (
              <>
                {/* Show scramble, progress, and timer if not completed */}
                {!isCompleted && (
                  <>
                    <RoomScrambleDisplay scramble={currentScramble} />

                    <RoomProgress
                      userHasJoined={userHasJoined}
                      currentSolveIndex={currentSolveIndex}
                      totalSolves={userHasJoined.totalSolves}
                      isCompleted={isCompleted}
                    />

                    <RoomTimer
                      onSolveComplete={handleSolveComplete}
                      event={room.event}
                      scramble={currentScramble}
                      solveNumber={currentSolveIndex + 1}
                      totalSolves={userHasJoined.totalSolves}
                      isDisabled={isExpired}
                    />
                  </>
                )}

                {/* Show user solves card for completed users or users with progress */}
                {(isCompleted || userParticipation?.solves?.length > 0) && (
                  <UserSolvesCard
                    solves={userParticipation?.solves || []}
                    totalSolves={userHasJoined.totalSolves}
                    format={room.format}
                    currentSolveIndex={currentSolveIndex}
                    isCompleted={isCompleted}
                    bestSingle={userHasJoined.bestSingle}
                    average={userHasJoined.average}
                  />
                )}
              </>
            )}
          </div>

          {/* Right Column - Preview & Leaderboard */}
          <div className="xl:col-span-2 space-y-4 md:space-y-6 order-last xl:order-none">
            {/* Only show scramble preview if user hasn't completed and has joined */}
            {userHasJoined && currentScramble && !isCompleted && (
              <ScramblePreview scramble={currentScramble} event={room.event} />
            )}

            <RoomLeaderboard
              participants={participants}
              room={{
                roomId: room.roomId,
                event: room.event,
                name: room.name,
                format: room.format,
              }}
            />
          </div>
        </div>
      )}

      {/* Edit Room Modal */}
      {showEditModal && (
        <EditRoomModal
          isOpen={showEditModal}
          onClose={() => setShowEditModal(false)}
          room={{
            _id: room._id,
            roomId: room.roomId,
            name: room.name,
            description: room.description || "",
            format: room.format,
            expiresAt: room.expiresAt,
          }}
        />
      )}
    </div>
  );
}