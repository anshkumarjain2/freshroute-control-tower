"""Phase 1 tests: database schema, seed determinism, Q10 shelf-life & chilling physics."""
from __future__ import annotations

import pytest
from sqlalchemy import create_engine, event
from sqlalchemy.orm import sessionmaker

from app.database import Base
from app.models import Batch, Crop, Location, Vehicle
from app.seed import reset_and_seed_db
from app.shelf_life import (
    CropParams,
    delivery_loss_fraction,
    effective_shelf_life_hours,
    has_ethylene_conflict,
    integrate_constant_temp,
    remaining_hours,
    step_life_used,
)


def _make_memory_session():
    engine = create_engine("sqlite:///:memory:", connect_args={"check_same_thread": False})

    @event.listens_for(engine, "connect")
    def _fk_on(dbapi_conn, _rec):
        cursor = dbapi_conn.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()

    Base.metadata.create_all(bind=engine)
    return sessionmaker(bind=engine)()


def test_heat_shortens_shelf_life():
    spinach = CropParams(
        code="spinach", name="Spinach", l_ref_hours=24.0, t_ref_c=20.0, q10=2.5, chilling_limit_c=0.0
    )
    cool_life = effective_shelf_life_hours(spinach, 4.0)
    warm_life = effective_shelf_life_hours(spinach, 20.0)
    hot_life = effective_shelf_life_hours(spinach, 38.0)

    assert cool_life > warm_life > hot_life

    # Same 3-hour exposure uses much more life in Indore May heat than in a reefer
    used_cool = integrate_constant_temp(spinach, 0.0, 180.0, 4.0)
    used_hot = integrate_constant_temp(spinach, 0.0, 180.0, 38.0)
    assert used_hot > used_cool * 10.0


def test_below_chilling_limit_uses_life_faster():
    banana = CropParams(
        code="banana",
        name="Banana",
        l_ref_hours=108.0,
        t_ref_c=20.0,
        q10=2.1,
        chilling_limit_c=13.0,
        chilling_sensitivity=0.28,
    )
    life_at_limit = effective_shelf_life_hours(banana, 13.0)
    life_chilled = effective_shelf_life_hours(banana, 4.0)
    life_very_cold = effective_shelf_life_hours(banana, 1.0)

    assert life_chilled < life_at_limit
    assert life_very_cold < life_chilled

    used_at_limit = step_life_used(banana, 0.0, 13.0, step_minutes=5)
    used_chilled = step_life_used(banana, 0.0, 4.0, step_minutes=5)
    assert used_chilled > used_at_limit


def test_exact_q10_and_remaining_hours_formula():
    crop = CropParams(
        code="test", name="Test", l_ref_hours=100.0, t_ref_c=20.0, q10=2.0, chilling_limit_c=0.0
    )
    assert effective_shelf_life_hours(crop, 20.0) == pytest.approx(100.0)
    assert effective_shelf_life_hours(crop, 30.0) == pytest.approx(50.0)
    assert effective_shelf_life_hours(crop, 10.0) == pytest.approx(200.0)

    used = step_life_used(crop, 0.0, 30.0, step_minutes=5)
    assert used == pytest.approx((5.0 / 60.0) / 50.0)
    assert remaining_hours(crop, used, 30.0) == pytest.approx((1.0 - used) * 50.0)


def test_loss_curve_piecewise_linear():
    assert delivery_loss_fraction(0.0, 0.30) == pytest.approx(0.0)
    assert delivery_loss_fraction(0.70, 0.30) == pytest.approx(0.0)  # 30% remaining
    assert delivery_loss_fraction(0.85, 0.30) == pytest.approx(0.5)  # 15% remaining -> 50% loss
    assert delivery_loss_fraction(1.0, 0.30) == pytest.approx(1.0)   # 0% remaining -> 100% loss
    assert delivery_loss_fraction(1.2, 0.30) == pytest.approx(1.0)   # clamped


def test_ethylene_conflict_detection():
    tomato = CropParams("tomato", "Tomato", 96, 20, 2.0, 10, ethylene_producer=True, ethylene_sensitive=False)
    spinach = CropParams("spinach", "Spinach", 24, 20, 2.5, 0, ethylene_producer=False, ethylene_sensitive=True)
    potato = CropParams("potato", "Potato", 720, 20, 1.8, 7, ethylene_producer=False, ethylene_sensitive=False)

    assert has_ethylene_conflict(tomato, spinach) is True
    assert has_ethylene_conflict(spinach, tomato) is True
    assert has_ethylene_conflict(tomato, potato) is False
    assert has_ethylene_conflict(spinach, potato) is False


def test_seed_schema_and_determinism():
    s1 = _make_memory_session()
    s2 = _make_memory_session()
    info1 = reset_and_seed_db(s1, seed=42, weather_mode="may_heatwave")
    info2 = reset_and_seed_db(s2, seed=42, weather_mode="may_heatwave")

    assert info1 == info2
    assert s1.query(Crop).count() == 7
    assert s1.query(Location).count() == 10
    assert s1.query(Vehicle).count() == 4
    assert s1.query(Batch).count() == 18
    assert 1.5 <= info1["load_ratio"] <= 2.0

    # All crops marked approximate with non-empty source
    for c in s1.query(Crop).all():
        assert c.is_approximate is True
        assert len(c.source) > 10

    b1 = [(b.code, b.weight_kg, b.initial_life_used) for b in s1.query(Batch).order_by(Batch.code).all()]
    b2 = [(b.code, b.weight_kg, b.initial_life_used) for b in s2.query(Batch).order_by(Batch.code).all()]
    assert b1 == b2
