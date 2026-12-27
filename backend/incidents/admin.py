from django.contrib import admin
from django.contrib.auth.admin import UserAdmin as BaseUserAdmin
from .models import Incident, IncidentAuditLog, IncidentComment, User


@admin.register(User)
class UserAdmin(BaseUserAdmin):
    list_display = ("username", "email", "role", "is_staff", "is_active")
    list_filter = ("role", "is_staff", "is_active")
    fieldsets = BaseUserAdmin.fieldsets + (
        ("Command Center Role", {"fields": ("role",)}),
    )
    add_fieldsets = BaseUserAdmin.add_fieldsets + (
        ("Command Center Role", {"fields": ("role",)}),
    )


@admin.register(Incident)
class IncidentAdmin(admin.ModelAdmin):
    list_display = (
        "id",
        "title",
        "severity",
        "status",
        "reporter",
        "assignee",
        "sla_due_at",
        "created_at",
    )
    list_filter = ("status", "severity", "category")
    search_fields = ("title", "description")


@admin.register(IncidentComment)
class IncidentCommentAdmin(admin.ModelAdmin):
    list_display = ("id", "incident", "author", "created_at")
    search_fields = ("message",)


@admin.register(IncidentAuditLog)
class IncidentAuditLogAdmin(admin.ModelAdmin):
    list_display = ("id", "incident", "action", "actor", "created_at")
    list_filter = ("action",)
    readonly_fields = ("incident", "actor", "action", "detail", "created_at")