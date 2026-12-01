---
tldr: On 4 October 2021, a routine maintenance command meant to assess backbone capacity accidentally **disconnected all of Facebook's data centres from each other**. An audit tool that should have blocked it had a bug. With the backbone gone, Facebook's DNS servers — designed to withdraw their **BGP** routes when they can't reach data centres — did exactly that, and Facebook, Instagram and WhatsApp vanished from the internet for about six hours. Recovery was slowed because the outage also took down the internal tools and physical access systems engineers needed.
---

## What happened

Facebook's **backbone** is the global network that connects its data centres to each other and to edge facilities. During routine maintenance, engineers issued a command intended to assess the availability of global backbone capacity. Instead, it **took down all connections in the backbone**. Facebook's systems include an **audit tool** to stop commands like that, but a **bug** in the tool let it through.

## Why it became total

Facebook runs its own **DNS** servers in smaller edge facilities. Those servers **advertise their IP prefixes to the internet using BGP** (Border Gateway Protocol — how networks tell each other which IP addresses they can reach).

As a safety design, DNS servers **disable their BGP advertisements** if they can't talk to the data centres — the assumption being that an unhealthy edge location should stop attracting traffic. With the backbone down, **every** DNS location concluded it was unhealthy at the same time and **withdrew its routes**.

```mermaid
flowchart LR
    Cmd["Maintenance command"] -->|"audit tool bug<br/>lets it through"| BB["Backbone down:<br/>data centres disconnected"]
    BB --> DNS["Edge DNS servers can't reach DCs"]
    DNS -->|"health check fails → withdraw BGP routes"| BGP["Prefixes disappear from internet"]
    BGP --> X["facebook.com does not resolve<br/>for the world"]
    BB --> Tools["Internal tools and access systems down too"]
```

The result: the rest of the internet could no longer find Facebook's DNS servers, so names like facebook.com didn't resolve. To users, it looked like Facebook had disappeared. The servers themselves were running; they just couldn't be reached.

## Why recovery took hours

- **Remote access was gone:** engineers couldn't reach data centres over the network because the network was what had failed. Internal tools they'd normally use were down for the same reason.
- **Physical access is deliberately hard:** data centres are designed to resist unauthorised access, and the systems for that were affected. Engineers had to be sent on site, gain access and work on hardened routers.
- **Turning everything back on safely:** bringing traffic back all at once could cause power surges and overload systems after hours of zero load. Facebook had practised "storm" drills — simulating major failures — which helped them ramp traffic back gradually.

Facebook noted that their security measures slowed recovery and that this was a trade-off they considered worthwhile — but they'd be studying how to make such recovery faster.

> [!TIP] A safety mechanism with a shared trigger is a single point of failure
> Each DNS server's "withdraw if unhealthy" logic was locally sensible. But all of them depended on the same signal (backbone reachability), so one failure made every location fail safe — simultaneously.

## Lessons for your systems

1. **Guardrails must be tested too:** the audit tool was the last line of defence, and it had a bug. Test safety tooling like production code.
2. **Correlated failure in health checks:** if every instance's health depends on one shared dependency, a dependency outage removes the whole fleet. Kubernetes analogue: liveness probes that check the database will restart every pod when the DB blips — use readiness for dependencies, liveness only for the process itself.
3. **Out-of-band management:** have a way to reach and operate your systems that doesn't depend on the production network (break-glass access, separate tooling).
4. **Practise recovery** at scale: game days for "everything is down", including cold starts and traffic ramp-up.
5. **Gradual recovery:** ramp traffic back to avoid thundering herds on caches and databases.
6. **DNS is critical infrastructure**: consider multiple providers and understand how your DNS availability depends on your own network.

> [!INTERVIEW]
> - *What's BGP and why did withdrawing routes take Facebook offline?* BGP announces which networks can reach which IP prefixes; withdrawn routes meant no path to Facebook's DNS.
> - *Liveness vs readiness probes?* Liveness restarts a broken process; readiness removes from traffic. Don't fail liveness on downstream dependencies.
> - *How would you design break-glass access?* Independent network path, offline credentials, regularly tested.
