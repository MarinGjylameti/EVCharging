using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace EVCharging.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class DriverChargingCards : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<Guid>(
                name: "remote_start_driver_id",
                table: "ocpp_connectors",
                type: "uuid",
                nullable: true);

            migrationBuilder.AddColumn<DateTimeOffset>(
                name: "remote_start_until",
                table: "ocpp_connectors",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "charging_card_id",
                table: "accounts",
                type: "character varying(20)",
                maxLength: 20,
                nullable: true);

            migrationBuilder.CreateIndex(
                name: "IX_ocpp_connectors_remote_start_driver_id",
                table: "ocpp_connectors",
                column: "remote_start_driver_id");

            migrationBuilder.CreateIndex(
                name: "IX_accounts_charging_card_id",
                table: "accounts",
                column: "charging_card_id",
                unique: true);

            migrationBuilder.AddForeignKey(
                name: "FK_ocpp_connectors_accounts_remote_start_driver_id",
                table: "ocpp_connectors",
                column: "remote_start_driver_id",
                principalTable: "accounts",
                principalColumn: "id",
                onDelete: ReferentialAction.SetNull);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "FK_ocpp_connectors_accounts_remote_start_driver_id",
                table: "ocpp_connectors");

            migrationBuilder.DropIndex(
                name: "IX_ocpp_connectors_remote_start_driver_id",
                table: "ocpp_connectors");

            migrationBuilder.DropIndex(
                name: "IX_accounts_charging_card_id",
                table: "accounts");

            migrationBuilder.DropColumn(
                name: "remote_start_driver_id",
                table: "ocpp_connectors");

            migrationBuilder.DropColumn(
                name: "remote_start_until",
                table: "ocpp_connectors");

            migrationBuilder.DropColumn(
                name: "charging_card_id",
                table: "accounts");
        }
    }
}
