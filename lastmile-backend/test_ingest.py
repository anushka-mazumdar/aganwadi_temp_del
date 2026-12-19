from db.engine import query

print("--- Testing Database Tables & Views ---")
tables = query("SELECT name, type FROM sqlite_master WHERE type IN ('table', 'view') ORDER BY type, name")
for t in tables:
    count = query(f"SELECT COUNT(*) as cnt FROM {t['name']}")[0]['cnt']
    print(f"[{t['type'].upper()}] {t['name']}: {count} records")

print("\n--- BS Kit Joined View Sample ---")
sample_bsk = query("SELECT AWCID, AWCName, Sector, DriverName, VehicleNumber, transit_delay_flag, transit_duration_days FROM vw_bskit_full LIMIT 2")
for r in sample_bsk:
    print(r)

print("\n--- Eggs Perishable Joined View Sample ---")
sample_egg = query("SELECT AWCID, AWCName, Sector, DriverName, VehicleNumber, StockoutRiskFlag, SpoilageRatePct, ColdChainBreak FROM vw_eggs_full LIMIT 2")
for r in sample_egg:
    print(r)

print("\n--- Transit Delays Summary ---")
delays = query("""
    SELECT 
        District, 
        COUNT(*) as total, 
        SUM(CASE WHEN transit_delay_flag = 1 THEN 1 ELSE 0 END) as delayed_count
    FROM vw_bskit_full 
    GROUP BY District
""")
for d in delays:
    print(d)
