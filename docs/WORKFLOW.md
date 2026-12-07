# System Workflow

How data moves through the Smart Factory Quality & Inventory Ecosystem, from
the simulated factory floor to the cloud copy.

Two versions of the same picture:

![System architecture](workflow.svg)

*`workflow.svg` — one-page architecture diagram, drop it straight into a
report or slide deck. This file has Mermaid diagrams that render on GitHub and
stay editable.*

---

## 1. System architecture

```mermaid
flowchart LR
    subgraph C["Clients · same Wi-Fi"]
        APP["Flutter app<br/>operator · inspector"]
        WEB["React dashboard<br/>manager"]
    end

    subgraph D["IRIV PiControl CM4"]
        NR["Node-RED :1880<br/>simulated factory floor"]
        API["Express API :4000<br/>JWT · roles · quality gate"]
        MG[("MongoDB :27017<br/>source of truth")]
    end

    subgraph S["Supabase · cloud copy"]
        PG[("PostgreSQL<br/>5 mirror tables")]
        ST["Storage<br/>defect-photos"]
    end

    APP <-->|"HTTP · JWT"| API
    WEB <-->|"HTTP · JWT"| API
    NR -->|"POST · x-api-key"| API
    API <-->|"mongoose"| MG
    API -.->|"upsert · service_role"| PG
    API -.->|"photo upload"| ST
```

**The four rules this diagram encodes**

1. The edge device owns the data.
2. Clients never talk to Supabase — only to the API.
3. The cloud is a copy, never the source of truth.
4. The quality decision is made server-side, never by the client.

---

## 2. Delivery lifecycle

```mermaid
stateDiagram-v2
    [*] --> pending: Node-RED creates the delivery
    pending --> passed: QC results within limits
    pending --> quarantined: QC exceeds a limit
    quarantined --> passed: re-test or manual review
    quarantined --> released: manager override
    passed --> released: manager release
    released --> [*]
```

`pending` means the test results have not arrived yet, or are incomplete for
that product type. A delivery never moves on its own — either QC data or a
human decision moves it.

> Note: the API currently allows a QC re-test on **any** delivery, including
> one already `released`. That is a known weakness, not intended behaviour.

---

## 3. The quality gate

The whole decision, exactly as `evaluate()` in `routes.js` implements it:

```mermaid
flowchart TD
    A["PATCH /api/deliveries/:id/qc<br/>inspector or manager"] --> B{"productType"}
    B -->|HDD| C{"badSectorCount sent?"}
    C -->|no| P["400 — results incomplete"]
    C -->|yes| D{"badSectorCount > 0"}
    D -->|yes| Q["quarantined<br/>failReasons recorded"]
    D -->|no| S["passed"]

    B -->|SSD| E{"thermalPeakC and<br/>throttleEvents sent?"}
    E -->|no| P
    E -->|yes| F{"thermalPeakC > 70 C<br/>or throttleEvents > 0"}
    F -->|yes| Q
    F -->|no| S
```

The thresholds live in one object, so changing them is a one-line edit:

```js
const LIMITS = { maxBadSectors: 0, maxThermalPeakC: 70, maxThrottleEvents: 0 };
```

Every outcome writes an `AuditLog` entry (`QC_RESULT` or `REVIEW`) and marks
the record `synced: false` so the cloud copy catches up.

---

## 4. Photo upload and sign-off

The only path where data leaves the device synchronously to the cloud.

```mermaid
sequenceDiagram
    autonumber
    participant I as Inspector
    participant A as Flutter app
    participant API as Express API
    participant SB as Supabase Storage
    participant M as MongoDB

    I->>A: capture the defect photo
    A->>API: POST /api/upload<br/>multipart field "photo", max 5 MB
    API->>SB: upload to bucket defect-photos
    SB-->>API: public URL
    API-->>A: 201 { photoUrl }
    I->>A: sign off the inspection
    A->>API: POST /api/inspections<br/>{ serial, result, photoUrl, notes }
    API->>M: insert Inspection
    API->>M: append AuditLog (SIGN_OFF)
    API-->>A: 201 Created
```

**What can go wrong here**

| Failure | Cause | What the app should do |
|---|---|---|
| `403` | account role is `operator` | upload is inspector/manager only |
| `400` | field not named `photo`, or not an image | check the form field name |
| `500` File too large | photo above 5 MB | compress before upload |
| `503` | Supabase not configured or paused | still allow sign-off without a photo |

The photo is **optional** on the inspection record, so a failed upload must not
block the QC sign-off.

---

## 5. Who can do what

| Action | `operator` | `inspector` | `manager` |
|---|:--:|:--:|:--:|
| Read deliveries, production, inventory, inspections | ✅ | ✅ | ✅ |
| Enter QC results — `PATCH /deliveries/:id/qc` | ❌ | ✅ | ✅ |
| Review or override a delivery — `PATCH /deliveries/:id` | ❌ | ✅ | ✅ |
| Upload a photo — `POST /upload` | ❌ | ✅ | ✅ |
| Sign off an inspection — `POST /inspections` | ❌ | ✅ | ✅ |
| Read the audit trail — `GET /audit` | ❌ | ❌ | ✅ |
| Re-push the cloud copy — `POST /sync/retry` | ❌ | ❌ | ✅ |
| Write from Node-RED — `POST /deliveries` etc. | `x-api-key` header instead of a login | | |

---

## 6. Cloud sync, and why it never blocks a write

```mermaid
flowchart LR
    W["API write"] --> DB["MongoDB save"]
    DB --> SY["sync(table, doc)"]
    SY --> UP{"Supabase reachable?"}
    UP -->|yes| OK["upsert by mongo_id<br/>synced = true"]
    UP -->|no| BAD["warning logged<br/>synced stays false"]
    BAD --> RETRY["POST /api/sync/retry<br/>manager, or ~/sync.sh"]
    RETRY --> SY
```

The record is saved locally **first**. A cloud failure is a warning, not an
error — which is why the device keeps working with no internet at all.

`POST /api/sync/retry` does not resend audit-log entries; use
`~/resync.js` + `~/sync.sh` on the device for a full rebuild.

---

## 7. Demo scenario

The flow's **Load demo scenario** button (`inj5`) creates three deliveries that
exercise every branch:

| Batch | Product | Test result | Outcome |
|---|---|---|---|
| `DLV-8001` | Blue HDD | 0 bad sectors | `passed` |
| `DLV-8002` | Black SSD | 84 C, 7 throttle events | `quarantined` |
| `DLV-8003` | Blue HDD | not tested | `pending` |

Run it once per database reset — batch numbers are unique, so a second run is
rejected with a duplicate-key error.
