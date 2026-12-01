"""Native Home Assistant activity, presented by Engelsoft."""
from asyncio import Lock
from pathlib import Path
import voluptuous as vol
from homeassistant.components import frontend, panel_custom, websocket_api
from homeassistant.components.http import StaticPathConfig
from homeassistant.helpers.storage import Store
from .const import DOMAIN, PANEL, VERSION


@websocket_api.websocket_command({vol.Required("type"): f"{DOMAIN}/preferences/get"})
@websocket_api.async_response
async def websocket_get_preferences(hass, connection, msg):
    """Read the authenticated user's persistent display preference."""
    bucket = hass.data[DOMAIN]
    connection.send_result(msg["id"], bucket["preferences"].get(
        connection.user.id, {"overview_hidden": False}
    ))


@websocket_api.websocket_command({
    vol.Required("type"): f"{DOMAIN}/preferences/set",
    vol.Required("overview_hidden"): bool,
})
@websocket_api.async_response
async def websocket_set_preferences(hass, connection, msg):
    """Save only the current user's preference, acknowledging durable writes."""
    bucket = hass.data[DOMAIN]
    preference = {"overview_hidden": msg["overview_hidden"]}
    async with bucket["preferences_lock"]:
        updated = {**bucket["preferences"], connection.user.id: preference}
        await bucket["preferences_store"].async_save(updated)
        bucket["preferences"] = updated
    connection.send_result(msg["id"], preference)

async def async_setup(hass, config):
    """Initialize integration storage."""
    hass.data.setdefault(DOMAIN, {})
    return True

async def async_setup_entry(hass, entry):
    """Register the authenticated Activity panel."""
    bucket = hass.data.setdefault(DOMAIN, {})
    if "preferences_store" not in bucket:
        store = Store(hass, 1, f"{DOMAIN}.preferences")
        preferences = await store.async_load()
        bucket.update(preferences_store=store, preferences=preferences or {}, preferences_lock=Lock())
        websocket_api.async_register_command(hass, websocket_get_preferences)
        websocket_api.async_register_command(hass, websocket_set_preferences)
    if not bucket.get("static_registered"):
        await hass.http.async_register_static_paths([
            StaticPathConfig(f"/{DOMAIN}/frontend", str(Path(__file__).parent / "frontend"), False)
        ])
        bucket["static_registered"] = True
    await panel_custom.async_register_panel(
        hass, frontend_url_path=PANEL,
        webcomponent_name="engelsoft-activity-panel",
        module_url=f"/{DOMAIN}/frontend/panel.js?v={VERSION}",
        sidebar_title="Activity", sidebar_icon="mdi:timeline-text-outline",
        require_admin=False, config_panel_domain=DOMAIN,
    )
    return True

async def async_unload_entry(hass, entry):
    """Remove the sidebar panel."""
    frontend.async_remove_panel(hass, PANEL)
    return True
