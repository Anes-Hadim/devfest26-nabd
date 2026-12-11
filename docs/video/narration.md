# Nabd video: narration

`nabd-video.mp4` (4:38, 1080p) works on its own: every scene carries its own on-screen caption. If one of us records a voice, read the lines below over it; each starts at the time shown, and a calm pace (about 140 words a minute) fits.

Record in a quiet room, phone close to the mouth, then add the voice to the video:

```bash
ffmpeg -i nabd-video.mp4 -i voice.m4a -map 0:v -map 1:a -c:v copy -c:a aac -b:a 160k -shortest nabd-video-voice.mp4
```

| Time | On screen | Say |
|---|---|---|
| 0:00 | Title | Nabd: hospitals that keep working when the network goes down. |
| 0:05 | Karim | At CHU A, Karim, 54, has chest pain. He may need surgery only CHU B performs. |
| 0:12 | The problem | Algeria is moving hospitals onto digital records. But the internet is cut every exam season, and blackouts happen. When the link drops, it's back to paper. |
| 0:25 | What exists today | Paper and phone always work, but leave no trace. National platforms can be verified, but need a reachable centre. We wanted both. |
| 0:36 | Our idea | Every department runs on its own PC with a full copy, synced locally. Hospitals share a logbook, with no central server. Shared files are encrypted; two of three key pieces open them. |
| 0:50 | The rule for working alone | We decided what each action may do alone. Orders: always. Results: owner only, with a second signature. Beds and stock: shares handed out in advance. Transfers: wait for the link. |
| 1:02 | Emergency PC | This is the real software. The nurse signs in on the emergency department's own PC and registers Karim. The record is copied to every department over the hospital network. |
| 1:24 | Troponin order | The doctor orders an urgent troponin test. It goes straight onto the lab's to-do list. |
| 1:40 | Laboratory | On the lab PC the test is waiting. The technician enters the result: 412, far above normal. |
| 1:56 | Biologist | A second person, the biologist, validates the result. |
| 2:04 | Network monitor | The whole network: three hospitals linked through their gateways. The cardiology PC crashes; the other departments keep working. It comes back with an empty disk and rebuilds from its neighbours in under a second. |
| 2:28 | Referral | Karim needs CHU B, and now the link between hospitals is down. The doctor writes the referral anyway; it waits. When the link returns it leaves encrypted, and two of the three hospitals record it in the shared logbook. |
| 3:01 | CHU B admission | At CHU B, opening the file first writes a request in the logbook: no trace, no key. The admission officer sees what her job needs, not the lab report, and accepts the transfer. |
| 3:25 | CHU A offline | Now CHU A goes completely offline. CHU B and EHS C are still two out of three, so the cardiologist opens the file, troponin included. |
| 3:43 | EHS C | Every hospital is organised differently. EHS C has no lab department, so its own file puts lab staff in the emergency room. The safety rules stay the same. |
| 3:59 | What we measured | Referrals agreed in under a second, crashed PCs rebuilt in under one and a half, and all 96 outage checks pass. |
| 4:08 | Why it matters | For Karim: no lost paper, no repeated test. For staff: no retyping. For hospitals: every read traced, no licence, data kept in Algeria. |
| 4:20 | Our first step | We'd start with CHU Béjaïa, EPH Akbou and EPH Sidi Aïch: agreement, data protection declaration, installation, then live emergency referrals by month two. |
| 4:32 | End | Nabd. Thank you. |

Every patient in the video is invented; the data is synthetic.
