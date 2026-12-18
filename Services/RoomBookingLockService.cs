using System.Collections.Concurrent;

namespace MeetingRoomBooking.Services;

/// <summary>
/// Serializes booking mutations per room ID to prevent SQL deadlocks under concurrent requests
/// and guarantee deterministic 409 Conflict responses when two users book the same slot simultaneously.
/// </summary>
public class RoomBookingLockService
{
    private readonly ConcurrentDictionary<int, SemaphoreSlim> _roomSemaphores = new();

    public async Task<IAsyncDisposable> AcquireAsync(int roomId, CancellationToken ct = default)
    {
        var sem = _roomSemaphores.GetOrAdd(roomId, _ => new SemaphoreSlim(1, 1));
        await sem.WaitAsync(ct);
        return new Releaser(sem, null);
    }

    public async Task<IAsyncDisposable> AcquirePairAsync(int roomId1, int roomId2, CancellationToken ct = default)
    {
        if (roomId1 == roomId2)
        {
            return await AcquireAsync(roomId1, ct);
        }

        // Always acquire locks in ascending roomId order to prevent cross-room deadlocks
        var firstId = Math.Min(roomId1, roomId2);
        var secondId = Math.Max(roomId1, roomId2);

        var firstSem = _roomSemaphores.GetOrAdd(firstId, _ => new SemaphoreSlim(1, 1));
        var secondSem = _roomSemaphores.GetOrAdd(secondId, _ => new SemaphoreSlim(1, 1));

        await firstSem.WaitAsync(ct);
        try
        {
            await secondSem.WaitAsync(ct);
            return new Releaser(firstSem, secondSem);
        }
        catch
        {
            firstSem.Release();
            throw;
        }
    }

    private sealed class Releaser : IAsyncDisposable
    {
        private readonly SemaphoreSlim _first;
        private readonly SemaphoreSlim? _second;

        public Releaser(SemaphoreSlim first, SemaphoreSlim? second)
        {
            _first = first;
            _second = second;
        }

        public ValueTask DisposeAsync()
        {
            _second?.Release();
            _first.Release();
            return ValueTask.CompletedTask;
        }
    }
}
